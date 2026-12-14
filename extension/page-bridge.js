/* YouTube Music for Discord - page side.
   Runs in the page world, where YouTube's player object lives: a content
   script cannot see page JavaScript, so this file reads the song and posts
   it to content.js, which forwards it to the worker. */
(() => {
  "use strict";
  const EVERY_MS = 2000;
  const ART_MAX = 256;
  const TAG = "ytm-presence-page";

  let lastReal = null;

  function text(value) {
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  }

  function playerDetails() {
    // #movie_player holds the player response; ytmusic-player wraps it.
    for (const selector of ["#movie_player", "ytmusic-player"]) {
      const player = document.querySelector(selector);
      const response = player && typeof player.getPlayerResponse === "function"
        ? player.getPlayerResponse()
        : null;
      const details = response && response.videoDetails;
      if (details && text(details.title)) return details;
    }
    return null;
  }

  // An ad is not the song. Its clock must never reach the card.
  function adPlaying() {
    return !!document.querySelector("#movie_player.ad-showing, #movie_player.ad-interrupting");
  }

  function mediaElement() {
    return document.querySelector("video.html5-main-video") || document.querySelector("video");
  }

  function largestThumbnail(details) {
    const thumbnails = details && details.thumbnail && details.thumbnail.thumbnails;
    if (!Array.isArray(thumbnails)) return "";
    const usable = thumbnails
      .filter((item) => item && typeof item.url === "string")
      .sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0));
    return usable.length ? usable[0].url : "";
  }

  // The card wants a square picture. Google's image CDN takes a size hint at
  // the end of the path, so ask for 512px. The hint goes before any query.
  function squareArt(url) {
    if (!url || !/^https:\/\//i.test(url)) return "";
    let next = url;
    if (/^https:\/\/[^/]*\.(googleusercontent\.com|ggpht\.com)\//i.test(url)) {
      const split = url.indexOf("?");
      const base = split === -1 ? url : url.slice(0, split);
      const tail = split === -1 ? "" : url.slice(split);
      next = (/=(w|s)\d+(-h\d+)?(-[a-z0-9]+)*$/i.test(base)
        ? base.replace(/=(w|s)\d+(-h\d+)?(-[a-z0-9]+)*$/i, "=w512-h512")
        : base + "=w512-h512") + tail;
    }
    return next.length <= ART_MAX ? next : "";
  }

  function artwork(details) {
    const fromResponse = squareArt(largestThumbnail(details));
    if (fromResponse) return fromResponse;
    const bar = document.querySelector("ytmusic-player-bar img");
    return squareArt((bar && (bar.currentSrc || bar.src)) || "");
  }

  function barTitle() {
    const node = document.querySelector("ytmusic-player-bar .title");
    return node ? text(node.getAttribute("title") || node.textContent) : "";
  }

  function barArtist() {
    const byline = document.querySelector("ytmusic-player-bar .byline");
    if (!byline) return "";
    const link = byline.querySelector("a");
    if (link) return text(link.textContent);
    return text(byline.textContent).split("•")[0].trim();
  }

  function readTrack() {
    const media = mediaElement();
    const duration = media ? Number(media.duration) : 0;
    const position = media && Number.isFinite(media.currentTime)
      ? Math.max(0, Math.round(media.currentTime * 1000))
      : 0;
    const playing = !!media && !media.paused && !media.ended;
    const details = playerDetails();

    if (details) {
      const title = text(details.title);
      if (title) {
        // Auto-generated art tracks name the channel "Artist - Topic".
        const artist = text(details.author || details.ownerChannelName || "")
          .replace(/\s*-\s*Topic$/i, "");
        return {
          title: title.slice(0, 200),
          artist: artist.slice(0, 200),
          videoId: typeof details.videoId === "string" ? details.videoId : "",
          positionMs: position,
          durationMs: Number.isFinite(duration) && duration > 0 ? Math.round(duration * 1000) : 0,
          playing,
          artworkUrl: artwork(details),
        };
      }
    }

    // Backup: the player bar, if the player object is not there.
    const title = barTitle();
    if (!title) return null;
    const bar = document.querySelector("ytmusic-player-bar img");
    const video = new URL(location.href).searchParams.get("v") || "";
    return {
      title: title.slice(0, 200),
      artist: barArtist().slice(0, 200),
      videoId: /^[A-Za-z0-9_-]{6,20}$/.test(video) ? video : "",
      positionMs: position,
      durationMs: Number.isFinite(duration) && duration > 0 ? Math.round(duration * 1000) : 0,
      playing,
      artworkUrl: squareArt((bar && (bar.currentSrc || bar.src)) || ""),
    };
  }

  function payload() {
    if (adPlaying()) {
      return lastReal ? { ...lastReal, playing: false } : { clear: true };
    }
    const track = readTrack();
    if (!track) {
      lastReal = null;
      return { clear: true };
    }
    lastReal = track;
    return track;
  }

  function send() {
    try {
      window.postMessage({ source: TAG, payload: payload() }, "*");
    } catch (_) {}
  }

  send();
  setInterval(send, EVERY_MS);
})();
