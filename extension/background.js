/* YouTube Music for Discord — extension worker.
 * Keeps one loopback socket to the desktop app and forwards the song of one
 * YouTube Music tab. The app is optional: a closed app is a quiet, normal
 * state, and the socket is retried at most every 10 seconds.
 */
const PRESENCE_URL = "ws://127.0.0.1:47833";
const RETRY_MS = 10_000;
const RESEND_MS = 10_000;
const TTL_MS = 8_000;

let socket = null;
let latest = null;
let latestAt = 0;
let nextTry = 0;
let seq = 0;
const tabs = new Map();

function text(value, max) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function clean(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (value.clear === true) return { clear: true };
  const title = text(value.title, 200).trim();
  if (!title) return null;
  const position = Number(value.positionMs);
  const duration = Number(value.durationMs);
  return {
    title,
    artist: text(value.artist, 200).trim(),
    videoId: /^[A-Za-z0-9_-]{6,20}$/.test(value.videoId || "") ? value.videoId : "",
    positionMs: Number.isFinite(position) ? Math.max(0, Math.round(position)) : 0,
    durationMs: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 0,
    playing: value.playing === true,
    artworkUrl: /^https:\/\//i.test(value.artworkUrl || "") && value.artworkUrl.length <= 256
      ? value.artworkUrl
      : "",
  };
}

function connect() {
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  const now = Date.now();
  if (now < nextTry) return;
  nextTry = now + RETRY_MS;
  let next;
  try {
    next = new WebSocket(PRESENCE_URL);
  } catch (_) {
    return;
  }
  socket = next;
  next.addEventListener("open", () => {
    // Never resend an old frame. A worker that wakes after a pause must not
    // put a stale "Paused" card back after the app cleared it.
    if (latest && Date.now() - latestAt < RESEND_MS) next.send(JSON.stringify(latest));
  });
  next.addEventListener("close", () => {
    if (socket === next) socket = null;
    nextTry = Date.now() + RETRY_MS;
  });
  next.addEventListener("error", () => {
    try {
      next.close();
    } catch (_) {}
  });
}

function choose() {
  const now = Date.now();
  for (const [tabId, entry] of tabs) {
    if (now - entry.at > TTL_MS) tabs.delete(tabId);
  }
  const entries = [...tabs.values()];
  if (!entries.length) return { clear: true };
  // A playing tab always beats a paused one. Among equals, the tab heard from
  // last wins, so two tabs cannot fight over the card.
  const playing = entries.filter((entry) => entry.payload.playing);
  const pool = playing.length ? playing : entries;
  pool.sort((a, b) => b.seq - a.seq);
  return pool[0].payload;
}

function push(payload) {
  latest = payload;
  latestAt = Date.now();
  if (!socket) connect();
  if (socket && socket.readyState === WebSocket.OPEN) {
    try {
      socket.send(JSON.stringify(payload));
    } catch (_) {}
  }
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!message || message.type !== "ytm-presence") return false;
  // Only a content script on YouTube Music may feed the bridge. The URL is set
  // by the browser, not by the message.
  const tabUrl = sender && sender.tab && sender.tab.url ? String(sender.tab.url) : "";
  if (!tabUrl.startsWith("https://music.youtube.com/")) return false;
  const payload = clean(message.payload);
  if (!payload) return false;
  const tabId = sender.tab.id;
  if (payload.clear) tabs.delete(tabId);
  else tabs.set(tabId, { payload, at: Date.now(), seq: ++seq });
  push(choose());
  return false;
});
