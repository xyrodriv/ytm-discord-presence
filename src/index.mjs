import { appendFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@xhayper/discord-rpc";
import { WebSocketServer } from "ws";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CONFIG_PATH = path.join(ROOT, "config.json");
const PORT = 47833;
const STALE_MS = 15_000;
// A paused card does not change. Chrome slows page timers in hidden tabs to
// about one a minute, so keep a paused card just past that: long enough to
// stop flicker, short enough to clear after a crash.
const STALE_PAUSED_MS = 70_000;
const MIN_UPDATE_MS = 5_000;
const COVER_MAX = 256;
const REFRESH_MS = 30_000;
const LISTEN_ONLY = process.argv.includes("--listen");
const SETUP_URL = "https://discord.com/developers/applications";

// A small log next to the app. It shows what the bridge received and what
// Discord was told, so a missing cover or timer can be traced. It starts empty
// on every run.
const LOG_PATH = path.join(ROOT, "presence.log");
try {
  writeFileSync(LOG_PATH, "");
} catch {}

function fileLog(...parts) {
  try {
    appendFileSync(LOG_PATH, `${new Date().toISOString()} ${parts.join(" ")}\n`);
  } catch {}
}

const log = (...parts) => {
  console.log("[presence]", ...parts);
  fileLog("[presence]", ...parts);
};

let config;
try {
  config = JSON.parse(await readFile(CONFIG_PATH, "utf8"));
} catch (error) {
  console.error("Could not read config.json:", error.message);
  fileLog("Could not read config.json:", error.message);
  process.exit(1);
}

const clientId = String(config.clientId || "").trim();

if (!LISTEN_ONLY && !/^\d{17,20}$/.test(clientId)) {
  console.error(`
Discord application ID is missing.

1. Open ${SETUP_URL}
2. Create an application and name it "YouTube Music".
3. Copy the Application ID into config.json.

No bot token or Discord login is needed.
`);
  fileLog("The Discord application ID is missing. Put it in config.json.");
  process.exit(1);
}

function text(value, max) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

// Discord fetches the cover itself. Only a plain https link is accepted, and it
// must fit Discord's 256 character limit for an image link.
function coverUrl(value) {
  if (typeof value !== "string") return "";
  const url = value.trim();
  return /^https:\/\//i.test(url) && url.length <= COVER_MAX ? url : "";
}

function normalize(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  if (raw.clear === true) return { clear: true, at: Date.now() };
  const title = text(raw.title, 200).trim();
  if (!title) return null;
  const position = Number(raw.positionMs);
  const duration = Number(raw.durationMs);
  return {
    title,
    artist: text(raw.artist, 200).trim(),
    videoId: typeof raw.videoId === "string" && /^[A-Za-z0-9_-]{6,20}$/.test(raw.videoId)
      ? raw.videoId
      : "",
    positionMs: Number.isFinite(position) ? Math.max(0, Math.round(position)) : 0,
    durationMs: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 0,
    playing: raw.playing === true,
    artworkUrl: coverUrl(raw.artworkUrl),
    at: Date.now(),
  };
}

function label(state) {
  if (!state || state.clear) return "nothing";
  return `${state.title} — ${state.artist || "unknown artist"}${state.playing ? "" : " (paused)"}`;
}

// Discord fetches the cover itself, so a dead link shows nothing. Check each
// new link once and write the result to presence.log.
const checkedCovers = new Set();

async function checkCover(state) {
  const url = state.artworkUrl;
  if (!url || checkedCovers.has(url)) return;
  checkedCovers.add(url);
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    const type = response.headers.get("content-type") || "";
    const ok = response.ok && /^image\//i.test(type);
    fileLog(ok ? "cover ok" : "cover failed", response.status, type || "no type", url.slice(0, 90));
    await response.body?.cancel();
  } catch (error) {
    fileLog("cover check failed", error?.message || error, url.slice(0, 90));
  }
}

function activityFor(state) {
  let stateLine = state.artist ? state.artist.slice(0, 110) : "";
  if (!state.playing) stateLine = stateLine ? `${stateLine} · Paused` : "Paused";
  const activity = {
    type: 2,
    details: state.title.slice(0, 128),
    state: stateLine.slice(0, 128) || "YouTube Music",
    instance: false,
  };
  if (state.artworkUrl) {
    // This library takes the image fields flat and builds Discord's assets
    // object itself. A nested `assets` key is ignored.
    activity.largeImageKey = state.artworkUrl;
  }
  if (state.videoId) {
    // Makes the cover clickable: it opens the song in YouTube Music.
    activity.largeImageUrl = "https://music.youtube.com/watch?v=" + state.videoId;
  }
  if (state.playing) {
    const limit = state.durationMs > 0 ? state.durationMs : state.positionMs;
    const position = Math.max(0, Math.min(state.positionMs, limit));
    activity.startTimestamp = Date.now() - position;
    // Discord draws the time bar on a Listening card only when the card has an
    // end time as well as a start time.
    if (state.durationMs > 0 && position < state.durationMs) {
      activity.endTimestamp = activity.startTimestamp + state.durationMs;
    }
  }
  return activity;
}

let latest = null;
let lastPublished = null;
let lastSentAt = 0;
let publishTimer = 0;
let publishing = false;
let discord = null;
let connecting = false;
let retryTimer = 0;
let discordProblem = "";
let lastLogged = "";
let lastCover = "";

function changedEnough(state) {
  if (!lastPublished) return true;
  const wasClear = lastPublished.clear === true;
  const isClear = state.clear === true;
  if (wasClear !== isClear) return true;
  if (isClear) return false;
  if (
    state.title !== lastPublished.title ||
    state.artist !== lastPublished.artist ||
    state.videoId !== lastPublished.videoId ||
    state.artworkUrl !== lastPublished.artworkUrl ||
    state.playing !== lastPublished.playing
  ) {
    return true;
  }
  if (state.playing) {
    const expected = lastPublished.positionMs + (Date.now() - lastPublished.at);
    if (Math.abs(state.positionMs - expected) > 2500) return true;
  }
  return Date.now() - lastPublished.at >= REFRESH_MS;
}

async function publish(state) {
  if (publishing) return;
  publishing = true;
  lastSentAt = Date.now();
  const nextLabel = label(state);
  if (!state.clear) void checkCover(state);
  const cover = state.clear
    ? ""
    : state.artworkUrl
      ? `cover ${state.artworkUrl.length} chars`
      : "no cover";
  const shownChanged = nextLabel !== lastLogged || cover !== lastCover;
  try {
    if (LISTEN_ONLY) {
      if (shownChanged) {
        log("Would show:", nextLabel);
        log("Cover art:", state.artworkUrl ? new URL(state.artworkUrl).host : "none");
        log("Timer:", state.playing && state.durationMs > 0
          ? "progress bar"
          : state.playing ? "elapsed" : "none");
        log("Open link:", state.videoId ? "yes" : "none");
      }
    } else if (state.clear) {
      await discord.user.clearActivity();
      if (lastLogged !== "nothing") log("Cleared the Discord status.");
    } else {
      await discord.user.setActivity(activityFor(state));
      if (shownChanged) log("Now showing:", nextLabel, `(${cover})`);
    }
    lastLogged = nextLabel;
    lastCover = cover;
    lastPublished = state.clear ? { clear: true, at: Date.now() } : { ...state };
  } catch (error) {
    log("Discord update failed:", error?.message || error);
  } finally {
    publishing = false;
    if (latest && latest !== state) requestPublish();
  }
}

function requestPublish(force = false) {
  if (!latest) return;
  if (!LISTEN_ONLY && !discord?.user) return;
  if (!force && !changedEnough(latest)) return;
  if (publishTimer) return;
  const wait = Math.max(0, MIN_UPDATE_MS - (Date.now() - lastSentAt));
  if (wait > 0) {
    publishTimer = setTimeout(() => {
      publishTimer = 0;
      requestPublish();
    }, wait);
    return;
  }
  publish(latest);
}

function receive(raw) {
  const state = normalize(raw);
  if (!state) return;
  latest = state;
  requestPublish();
}

function scheduleDiscordRetry() {
  if (retryTimer || LISTEN_ONLY) return;
  retryTimer = setTimeout(() => {
    retryTimer = 0;
    connectDiscord();
  }, 10_000);
}

function connectDiscord() {
  if (LISTEN_ONLY || discord || connecting) return;
  connecting = true;
  const client = new Client({ clientId });
  client.on("ready", () => {
    connecting = false;
    discord = client;
    discordProblem = "";
    lastPublished = null;
    lastLogged = "";
    lastCover = "";
    log("Discord connected.");
    if (latest) requestPublish(true);
  });
  client.on("disconnected", () => {
    if (discord !== client) return;
    discord = null;
    connecting = false;
    lastPublished = null;
    log("Discord disconnected. Retrying in 10 seconds.");
    void client.destroy().catch(() => {});
    scheduleDiscordRetry();
  });
  client.login().catch(async (error) => {
    if (discord === client) return;
    connecting = false;
    try {
      await client.destroy();
    } catch {}
    const message = error?.message || String(error);
    if (message !== discordProblem) {
      discordProblem = message;
      log("Waiting for Discord. Open the Discord desktop app.");
      log("Reason:", message);
    }
    scheduleDiscordRetry();
  });
}

const wss = new WebSocketServer({
  host: "127.0.0.1",
  port: PORT,
  maxPayload: 16 * 1024,
});

let bridgeClients = 0;

wss.on("listening", () => {
  log(`Bridge ready on ws://127.0.0.1:${PORT}.`);
  if (LISTEN_ONLY) log("Listen mode: Discord is off. Track updates print here.");
});

wss.on("error", (error) => {
  if (error?.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Close the other copy of this app.`);
    fileLog(`Port ${PORT} is already in use. Close the other copy of this app.`);
  } else {
    console.error("Bridge error:", error?.message || error);
  }
  process.exit(1);
});

wss.on("connection", (socket, request) => {
  const origin = String(request.headers.origin || "");
  if (origin && !origin.startsWith("chrome-extension://") && origin !== "https://music.youtube.com") {
    socket.close(1008, "Origin not allowed");
    return;
  }
  bridgeClients += 1;
  if (bridgeClients === 1) log("YouTube Music extension connected.");
  socket.on("message", (data) => {
    let payload;
    try {
      payload = JSON.parse(data.toString("utf8"));
    } catch {
      return;
    }
    receive(payload);
  });
  socket.on("close", () => {
    bridgeClients = Math.max(0, bridgeClients - 1);
    if (bridgeClients === 0) log("YouTube Music extension disconnected.");
  });
  socket.on("error", () => {});
});

setInterval(() => {
  if (!latest || latest.clear) return;
  const limit = latest.playing ? STALE_MS : STALE_PAUSED_MS;
  if (Date.now() - latest.at > limit) {
    latest = { clear: true, at: Date.now() };
    requestPublish();
  }
}, 1000);

let shuttingDown = false;

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearTimeout(publishTimer);
  clearTimeout(retryTimer);
  try {
    await discord?.user?.clearActivity();
  } catch {}
  try {
    await discord?.destroy();
  } catch {}
  try {
    wss.close();
  } catch {}
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

console.log("YouTube Music for Discord");
console.log("Local bridge only. No account tokens.");

connectDiscord();
