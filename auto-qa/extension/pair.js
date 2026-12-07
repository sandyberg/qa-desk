const reqId = location.hash.slice(1);
chrome.runtime.sendMessage({ type: "pair-details", reqId }, (info) => {
  if (!info) {
    document.body.textContent = "This request has expired. Close this window.";
    return;
  }
  document.getElementById("tab").textContent = info.tabUrl;
  document.getElementById("frame").textContent = info.frameUrl || info.frameOrigin || "(unknown)";
});
document.getElementById("allow").onclick = () => chrome.runtime.sendMessage({ type: "pair-answer", reqId, allow: true });
document.getElementById("deny").onclick = () => chrome.runtime.sendMessage({ type: "pair-answer", reqId, allow: false });
