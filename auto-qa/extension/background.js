// Service worker: decides what each page may do, then relays to the native helper (com.qadesk.auto_qa)
// and streams its messages back.
//
// Two kinds of page may talk to us:
//  - local QA Desk pages on PAGE_ORIGINS, and
//  - Claude artifacts the user approved here, one by one, in an extension-owned window. Every artifact runs
//    on the same claude.ai hosts, so without that approval any artifact could start Claude runs.
// The allowed URLs come from config/allowed-urls.json, the one list (QAD-10): scripts/sync-allowlist.mts writes them here.
import { PAGE_ORIGINS, TARGET_ORIGINS, ARTIFACT_BRIDGE } from "./allowlist.js";

const HOST = "com.qadesk.auto_qa";
const ARTIFACT_TAB = /^https:\/\/claude\.ai\/(?:artifact|public\/artifacts)\/([A-Za-z0-9_-]{6,80})(?:[/?#]|$)/;
const PAGE_TYPES = new Set(["bridge-hello", "pair-request", "ping", "run", "continue", "cancel", "open-terminal", "code"]);

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function hostOf(origin) {
  try {
    return new URL(origin).hostname;
  } catch {
    return null;
  }
}

// Who is on the other end of this port?
function whoIs(sender) {
  const origin = originOf(sender.url);
  if (PAGE_ORIGINS.includes(origin)) return { kind: "local", pageOrigin: origin };
  const m = (sender.tab?.url || "").match(ARTIFACT_TAB);
  if (m && !ARTIFACT_BRIDGE) return { kind: "unknown", why: "Claude artifacts are turned off for QA Desk on this computer (artifactBridge in auto-qa/config/allowed-urls.json).", frameUrl: sender.url, tabUrl: sender.tab?.url };
  // Artifact code always runs in a frame inside the artifact's own claude.ai page; the top frame is claude.ai itself.
  if (!m || sender.frameId === 0) return { kind: "unknown", why: "Open the artifact on its own page (claude.ai/artifact/…) to connect it to this computer.", frameUrl: sender.url, tabUrl: sender.tab?.url };
  return { kind: "artifact", id: m[1], tabUrl: sender.tab.url, frameUrl: sender.url || "", frameOrigin: sender.origin || origin };
}

async function approvedArtifacts() {
  return (await chrome.storage.local.get("approvedArtifacts")).approvedArtifacts || {};
}

// ---------- approval window ----------
const pending = new Map(); // reqId -> { info, resolve, windowId }
async function askApproval(info) {
  const reqId = crypto.randomUUID();
  return new Promise(async (resolve) => {
    pending.set(reqId, { info, resolve });
    const w = await chrome.windows.create({ url: `pair.html#${reqId}`, type: "popup", width: 500, height: 520, focused: true });
    if (pending.has(reqId)) pending.get(reqId).windowId = w.id;
  });
}
function settle(reqId, allow) {
  const p = pending.get(reqId);
  if (!p) return;
  pending.delete(reqId);
  p.resolve(allow);
  if (p.windowId) chrome.windows.remove(p.windowId).catch(() => {});
}
chrome.windows.onRemoved.addListener((windowId) => {
  for (const [id, p] of pending) if (p.windowId === windowId) settle(id, false);
});
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  // Only our own extension pages (pair.html, popup.html) use this channel.
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(""))) return;
  if (msg?.type === "pair-details") reply(pending.get(msg.reqId)?.info || null);
  else if (msg?.type === "pair-answer") {
    const p = pending.get(msg.reqId);
    if (p && msg.allow) {
      approvedArtifacts().then(async (all) => {
        all[p.info.id] = { approvedAt: new Date().toISOString(), tabUrl: p.info.tabUrl, frameOrigin: p.info.frameOrigin, frameHost: hostOf(p.info.frameOrigin) };
        await chrome.storage.local.set({ approvedArtifacts: all });
        settle(msg.reqId, true);
      });
    } else settle(msg.reqId, false);
  }
});

// ---------- page ports ----------
chrome.runtime.onConnect.addListener((pagePort) => {
  if (pagePort.name !== "qadesk-page") return;
  const who = whoIs(pagePort.sender);
  const pageOrigin = who.kind === "local" ? who.pageOrigin : who.kind === "artifact" ? `claude-artifact:${who.id}` : null;
  let approved = who.kind === "local";
  // An approval holds for the artifact's id *and* the frame host it ran on (claude.ai serves each artifact from its own
  // <slug>.frame.claudeusercontent.com host), so a different frame inside that tab can't use it.
  const isApproved = (all) => {
    const rec = all[who.id];
    return !!rec && (!rec.frameHost || rec.frameHost === hostOf(who.frameOrigin));
  };
  const ready = (who.kind === "artifact" ? approvedArtifacts().then((a) => (approved = isApproved(a))) : Promise.resolve()).then(status);
  let native = null;

  function post(msg) {
    try {
      pagePort.postMessage(msg);
    } catch {
      /* page went away */
    }
  }
  function status() {
    post({ type: "bridge-status", kind: who.kind, approved, artifactId: who.id || null, why: who.why || null });
  }
  const onStorage = (changes) => {
    if (who.kind === "artifact" && changes.approvedArtifacts) {
      const now = isApproved(changes.approvedArtifacts.newValue || {});
      if (now !== approved) {
        approved = now;
        if (!approved) native?.postMessage({ type: "cancel-all" });
        status();
      }
    }
  };
  chrome.storage.onChanged.addListener(onStorage);

  function connectNative() {
    if (native) return native;
    try {
      native = chrome.runtime.connectNative(HOST);
    } catch (e) {
      post({ type: "error", message: `Could not start native helper: ${e.message}` });
      return null;
    }
    native.onMessage.addListener(post);
    native.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError?.message;
      native = null;
      post({ type: "helper-disconnected", message: err || "Native helper exited" });
    });
    return native;
  }

  pagePort.onMessage.addListener(async (msg) => {
    if (!msg || !PAGE_TYPES.has(msg.type)) return;
    await ready;
    if (msg.type === "bridge-hello") return status();
    if (msg.type === "pair-request") {
      if (who.kind !== "artifact") return post({ type: "pair-declined", message: who.why || "Only Claude artifacts need approval." });
      if (!approved) approved = await askApproval({ id: who.id, tabUrl: who.tabUrl, frameUrl: who.frameUrl, frameOrigin: who.frameOrigin, title: String(msg.title || "").slice(0, 80) });
      return post(approved ? { type: "paired", artifactId: who.id } : { type: "pair-declined", message: "Not approved." });
    }
    if (!approved) return post({ type: "error", runId: msg.runId, reqId: msg.reqId, message: "This page isn't approved to use QA Desk on this computer." });
    // Command-line cases (QAD-58) don't open a site: the helper runs only commands its own commands.json allows.
    if (msg.type === "run" && msg.testCase?.kind !== "cli" && !TARGET_ORIGINS.includes(originOf(msg.targetUrl || msg.testCase?.url))) {
      return post({ type: "error", runId: msg.runId, message: `Target URL not allowed: ${msg.targetUrl || msg.testCase?.url}` });
    }
    const n = connectNative();
    if (n) n.postMessage({ ...msg, pageOrigin });
  });

  // A closed page stops its runs, so nothing keeps driving Chrome unattended.
  pagePort.onDisconnect.addListener(() => {
    chrome.storage.onChanged.removeListener(onStorage);
    if (native) {
      try {
        native.postMessage({ type: "cancel-all" });
      } catch {
        /* ignore */
      }
      setTimeout(() => native?.disconnect(), 500);
    }
  });
});
