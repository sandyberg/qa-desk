// Bridges a QA Desk page (local, or a Claude artifact) and the extension's service worker.
// Page -> window.postMessage({ source: "qadesk-page", ... })
// Page <- window.postMessage({ source: "qadesk-extension", ... })
// The service worker decides what a page may do; this script only relays, and only within its own window.
(() => {
  let port = null;
  // Sandboxed artifact frames have an opaque origin ("null"); posting to our own window with "*" is still
  // delivered only to this window.
  const target = window.location.origin === "null" ? "*" : window.location.origin;
  const toPage = (msg) => window.postMessage({ source: "qadesk-extension", ...msg }, target);

  function getPort() {
    if (port) return port;
    port = chrome.runtime.connect({ name: "qadesk-page" });
    port.onMessage.addListener(toPage);
    port.onDisconnect.addListener(() => {
      port = null;
    });
    return port;
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== "qadesk-page" || typeof data.type !== "string") return;
    const { source, ...msg } = data;
    if (msg.type === "hello") return announce();
    getPort().postMessage(msg);
  });

  function announce() {
    toPage({ type: "extension-ready", version: chrome.runtime.getManifest().version });
  }
  // Local QA Desk pages hear about us right away; artifact pages only when they say hello,
  // so we stay silent on every other claude.ai page.
  if (/^http:\/\/127\.0\.0\.1:/.test(window.location.origin)) announce();
})();
