/* YouTube Music for Discord - content side.
   The page script cannot use extension APIs, so it posts the song here and
   this small relay sends it to the worker. */
(() => {
  "use strict";
  const TAG = "ytm-presence-page";

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const message = event.data;
    if (!message || message.source !== TAG || !message.payload) return;
    try {
      chrome.runtime.sendMessage(
        { type: "ytm-presence", payload: message.payload },
        () => void chrome.runtime.lastError
      );
    } catch (_) {}
  }, false);

  // Closing the tab, leaving the site, or closing the browser must remove
  // the card. Otherwise it can stay on the last "Paused" frame.
  window.addEventListener("pagehide", () => {
    try {
      chrome.runtime.sendMessage(
        { type: "ytm-presence", payload: { clear: true } },
        () => void chrome.runtime.lastError
      );
    } catch (_) {}
  }, false);
})();
