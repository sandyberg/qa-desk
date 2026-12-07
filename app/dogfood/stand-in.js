// Stand-in for claude.ai (storage, Claude, the Jira connector) and for the extension + helper, used by serve.mjs.
// Scripted walk-throughs: ?scenario=<name> (see the load handler at the bottom).
(() => {
  const calls = (window.__calls = []);
  const log = (x) => { calls.push(x); const el = document.getElementById("__calls"); if (el) el.textContent = JSON.stringify(calls, null, 1); };
  window.addEventListener("error", (e) => log({ err: String(e.message) + " @" + e.lineno })); window.addEventListener("unhandledrejection", (e) => log({ err: "rej: " + String(e.reason?.stack || e.reason).slice(0, 300) }));
  const P = new URLSearchParams(location.search), scenario = P.get("scenario") || "", helper = P.get("helper") === "1";
  const docs = {};
  // ?prod=KAN-2,KAN-4: pretend those tickets' code already reached Prod (to show "Needs attention" without a real deploy).
  if (P.get("prod") || P.get("flagoff") || P.get("qasince") || P.get("fixv") || P.get("repocases") || P.get("acct") || P.get("linked")) {
    const keys = (P.get("prod") || "").split(","), real = window.fetch.bind(window);
    window.fetch = async (url, ...rest) => {
      const res = await real(url, ...rest);
      if (!String(url).endsWith("data.json")) return res;
      const b = await res.json();
      // ?qasince=KAN-2:2026-11-28: pretend the ticket moved to In QA on that day (to show "Waiting in QA").
      for (const kv of (P.get("qasince") || "").split(",").filter(Boolean)) { const [k, at] = kv.split(":"); const t = b.tickets.find((x) => x.ticket.key === k); if (t) t.ticket.statusHistory = [{ at: at + "T09:00:00.000-0800", from: "In Progress", to: t.ticket.status }]; }
      // ?fixv=KAN-1:1.4,KAN-3:1.3: the team keeps fix versions (config on), and these tickets carry them.
      if (P.get("fixv")) { b.config.releases = { ...b.config.releases, fixVersions: true }; for (const kv of P.get("fixv").split(",")) { const [k, v] = kv.split(":"); const t = b.tickets.find((x) => x.ticket.key === k); if (t) t.ticket.fixVersions = [{ name: v, released: false }]; } }
      // ?repocases=1: the team keeps cases in a repo (config on); the helper's read answers below.
      if (P.get("repocases")) b.config.qa = { ...b.config.qa, casesRepo: { repo: "demo/shop", dir: ".qa/cases" } };
      // ?acct=1: KAN-4's first case needs a kind of account, so "Find an account" shows (the helper reads the real UAT db).
      if (P.get("acct")) { const c = b.tickets.find((x) => x.ticket.key === "KAN-4")?.testcases?.cases?.[0]; if (c) c.account = "A shopper who can sign in and has a saved address."; }
      // ?linked=1: KAN-2 has a subtask, KAN-8, whose commit brought a file (QAD-39: code found through linked tickets).
      if (P.get("linked")) { const t = b.tickets.find((x) => x.ticket.key === "KAN-2"); t.ticket.related = [{ key: "KAN-8", how: "subtask", summary: "Cart totals API", status: "Done" }]; const r = t.code?.repos?.[0]; if (r) { r.files = [...r.files, { filename: "server/totals.mjs", status: "added", via: "KAN-8" }]; r.commits = [...(r.commits || []), { sha: "8a8a8a8", message: "KAN-8: cart totals API", via: "KAN-8" }]; } }
      window.__bundle = b;
      const off = P.get("flagoff"); // ?flagoff=promo-codes: that flag is fully off in Prod
      if (off) for (const t of b.tickets) for (const f of t.flags?.relevant || []) if (f.key === off) { f.values.prod = false; f.exposure = { ...f.exposure, prod: { state: "off", text: "Off" } }; }
      for (const t of b.tickets) if (keys.includes(t.ticket.key) && t.deploy?.prod) t.deploy.prod = { ...t.deploy.uat, state: "on", released: { repo: "demo/shop", sha: "f00dcafe12", createdAt: new Date().toISOString(), url: null } };
      return new Response(JSON.stringify(b), { headers: { "content-type": "application/json" } });
    };
  }
  const subs = [];
  const snap = (name) => ({ docs: Object.entries(docs).filter(([k]) => k.startsWith(name + "/") && !k.slice(name.length + 1).includes("/")).map(([k, v]) => ({ id: k.slice(name.length + 1), data: () => v })) });
  const col = (name) => ({
    doc: (id) => ({ set: async (v) => { docs[name + "/" + id] = v; log({ db: name + "/" + id, status: v.status, review: v.review?.state, tester: v.name, jira: v.jiraId }); subs.filter((s) => s.name === name).forEach((s) => s.fn(snap(name))); }, delete: async () => { delete docs[name + "/" + id]; log({ dbdel: name + "/" + id }); subs.filter((s) => s.name === name).forEach((s) => s.fn(snap(name))); } }),
    onSnapshot: (fn) => { subs.push({ name, fn }); setTimeout(() => fn(snap(name)), 50); },
  });
  if (scenario === "record") {
    const t = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    docs["runs/r-KAN-2-TC1"] = { caseId: "KAN-2-TC1", ticket: "KAN-2", status: "fail", runner: "auto-qa", runId: "r-KAN-2-TC1", environment: "uat", finishedAt: t(2), summary: "Check 3 failed", checks: [{ index: 1, status: "pass" }, { index: 2, status: "pass" }, { index: 3, status: "fail", observed: "Shipping reads $5.99, Total $65.97" }], review: { state: "approved" } };
    docs["runs/r-KAN-2-TC3"] = { caseId: "KAN-2-TC3", ticket: "KAN-2", status: "fail", runner: "guided", runId: "r-KAN-2-TC3", environment: "uat", finishedAt: t(1), checks: [{ index: 1, status: "pass" }, { index: 2, status: "pass" }, { index: 3, status: "fail", observed: "Subtotal reads $99.98000000000002" }], ...(P.get("rec") ? { recorded: { decision: "separate-bug", note: "Created KAN-9, linked to KAN-2, commented on KAN-2.", at: t(0.5), who: "Mitch Sandberg" } } : {}) };
    docs["runs/r-KAN-2-TC2"] = { caseId: "KAN-2-TC2", ticket: "KAN-2", status: "pass", runner: "guided", runId: "r-KAN-2-TC2", environment: "uat", finishedAt: t(1), checks: [1, 2, 3].map((i) => ({ index: i, status: "pass" })) };
  }
  // A closed ticket's QA record: KAN-1 was sent back once (round 1), then both cases passed (one by Claude).
  if (scenario === "done" || scenario === "rel") {
    const at = (d, h) => `2026-12-0${d}T${String(h).padStart(2, "0")}:00:00.000Z`;
    docs["runs/r-KAN-1-TC1-a"] = { caseId: "KAN-1-TC1", ticket: "KAN-1", status: "fail", runner: "guided", runId: "r-KAN-1-TC1-a", environment: "uat", finishedAt: at(2, 17), by: "u2", checks: [{ index: 1, status: "pass" }, { index: 2, status: "fail", note: "Products page shows 3 products, not 4" }, { index: 3, status: "pass" }, { index: 4, status: "pass" }], recorded: { decision: "in-scope", note: "Sent back to the developer.", at: at(2, 18), who: "Mitch Sandberg" } };
    docs["runs/r-KAN-1-TC1-b"] = { caseId: "KAN-1-TC1", ticket: "KAN-1", status: "pass", runner: "auto-qa", runId: "r-KAN-1-TC1-b", environment: "uat", finishedAt: at(3, 19), by: "u2", checks: [1, 2, 3, 4].map((i) => ({ index: i, status: "pass", observed: "As described." })), review: { state: "approved" } };
    docs["runs/r-KAN-1-TC2"] = { caseId: "KAN-1-TC2", ticket: "KAN-1", status: "pass", runner: "guided", runId: "r-KAN-1-TC2", environment: "uat", finishedAt: at(3, 20), by: "u2", checks: [{ index: 1, status: "pass", note: "Price shows $24.00" }] };
  }
  if (scenario === "allpass") for (const [id, n] of [["KAN-4-TC1", 4], ["KAN-4-TC2", 1]]) docs["runs/r-" + id] = { caseId: id, ticket: "KAN-4", status: "pass", runner: "guided", runId: "r-" + id, environment: id.endsWith("2") ? "prod" : "uat", finishedAt: new Date(Date.now() - 3600e3).toISOString(), checks: Array.from({ length: n }, (_, i) => ({ index: i + 1, status: "pass" })), by: "u2" };
  if (scenario.startsWith("team")) docs["testing/KAN-4"] = { by: "u2", jiraId: "j2", name: "Sam Rivera", at: new Date(Date.now() - 25 * 60e3).toISOString(), doing: "running Case 2" };
  const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADq0Kp5D7AAAAAElFTkSuQmCC";
  window.claude = { use: async (n) => ({
    db: { collection: col },
    user: { id: async () => "u1", profiles: async (ids) => Object.fromEntries(ids.map((i) => [i, { name: i === "u1" ? "Mitch" : "Sam" }])) },
    assets: { upload: async (b) => { log({ upload: b.size }); const url = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); return { id: "a" + calls.length, url: /^data:image\/(jpeg|png)/.test(url) ? url : PNG }; } },
    sample: Object.assign(async (p) => { log({ ask: p.slice(-120) }); await new Promise((r) => setTimeout(r, 200));
      // QAD-23: a Playwright draft (?pwbad=1: an answer that isn't a Playwright file).
      if (/## Playwright spec/.test(p)) { const id = (p.match(/## Test case ([A-Z]+-\d+-TC\d+)/) || [])[1] || "KAN-2-TC1"; return { text: P.get("pwbad") ? "Sorry, I can't see the app." : `Stand-in answer:\n\n\`\`\`ts\n// Guessed locators: the cart rows by their label text.\nimport { test, expect } from "@playwright/test";\n\ntest("${id}: Free shipping at $50 or more", async ({ page }) => {\n  await page.goto("/");\n  await page.getByRole("link", { name: /^Cart \\(\\d+\\)$/ }).click();\n  await page.getByRole("button", { name: "Empty cart" }).click();\n  await page.getByRole("link", { name: "Demo Shop" }).click();\n  await page.getByRole("button", { name: "Add to cart" }).first().click();\n  await page.getByRole("link", { name: "Cart (1)" }).click();\n  // Guards: charging shipping on orders the ticket says ship free.\n  await expect(page.getByText(/^Shipping:/).getByRole("strong")).toHaveText("Free");\n});\n\`\`\`` }; }
      return { text: "KAN-4 is **In QA** and on UAT. Both cases passed; it's ready to move on." }; },
      { json: async (p) => { log({ sample: p.slice(0, 40) }); await new Promise((r) => setTimeout(r, 200));
        // QAD-45 find-test-accounts: a plan with real SQL for the UAT db, then a pick from the rows (?acctnone=1: nothing fits).
        if (/## Skill: find-test-accounts/.test(p) && /At most 4 queries/.test(p)) return { conditions: [{ condition: "can sign in", decidedBy: "accounts.status = 'active' and accounts.deleted_at is null" }, { condition: "has a saved address", decidedBy: "an addresses row with deleted_at null" }], cantCheck: [], queries: [
          { why: "Test accounts that can sign in and have a saved address", sql: "SELECT a.id, a.email, a.status, count(ad.id) AS live_addresses FROM accounts a JOIN addresses ad ON ad.account_id = a.id AND ad.deleted_at IS NULL WHERE a.status = 'active' AND a.deleted_at IS NULL AND a.is_test = 1 GROUP BY a.id LIMIT 20" },
          { why: "Near misses: a removed address or a closed account", sql: "SELECT a.id, a.email, a.deleted_at AS closed_at, sum(ad.deleted_at IS NULL) AS live_addresses, sum(ad.deleted_at IS NOT NULL) AS removed_addresses FROM accounts a JOIN addresses ad ON ad.account_id = a.id WHERE a.is_test = 1 AND (a.deleted_at IS NOT NULL OR ad.deleted_at IS NOT NULL) GROUP BY a.id LIMIT 20" }] };
        if (/## Skill: find-test-accounts/.test(p)) return P.get("acctnone") ? { matches: [], nearMisses: [], none: "Stand-in answer: no test account has a saved address.", howToCreate: "Sign in to UAT as a test account and add an address in the account page." }
          : { matches: [{ account: "has.address@test.example.com", proof: [{ condition: "can sign in", evidence: "status = active, not closed" }, { condition: "has a saved address", evidence: "live_addresses = 1" }] }, { account: "loyal@test.example.com", proof: [{ condition: "can sign in", evidence: "status = active, not closed" }, { condition: "has a saved address", evidence: "live_addresses = 1" }] }],
            nearMisses: [{ account: "moved.away@test.example.com", fails: "has a saved address: its only address was removed (removed_addresses = 1)" }, { account: "closed@test.example.com", fails: "can sign in: the account was closed on 2026-11-30" }] }; const m = p.match(/## Test case ([A-Z]+-\d+)-TC(\d+)/), seen = (p.match(/\[FAIL\][^\n]*\n\s+(?:Tester noted|Observed): ([^\n]+)/) || [])[1] || "a check failed";
        // ?known=1: the failure matches an open bug already filed (KAN-6), so it's linked, not filed again.
        if (P.get("known") && /## Open bugs already filed[^#]*KAN-6/.test(p) && /## Test case KAN-2-TC3/.test(p)) return { decision: "separate-bug", existingBug: "KAN-6", confidence: "high", reason: "Stand-in answer: the long decimals are KAN-6's rounding bug, already open.", ticketComment: "Case 3 fails in UAT: Subtotal reads $99.98000000000002. This is KAN-6 (already open), not KAN-2's work; KAN-2 isn't blocked by it." };
        return { decision: "in-scope", confidence: "high", reason: P.get("real") ? "The case checks free shipping from $50 (criteria 3 and 4). The shop still charges shipping below $75, the threshold KAN-2 changed, so this is the ticket's own change failing." : `Stand-in answer: this failure is about what ${m?.[1] || "the ticket"} changed.`, ticketComment: `Case ${m?.[2] || "?"} fails in UAT: ${seen}` }; } }),
    mcp: {
      watchTool: (srv, tool, args, cb) => { if (scenario === "comment" || scenario === "record" || scenario.startsWith("team")) setTimeout(() => cb({ type: "result", result: { payload: { data: { issues: [] } } } }), 100); }, invalidate: async () => {},
      callTool: async (server, tool, args) => {
        log({ tool, ...(args.name ? { name: args.name } : {}), args: { ...args, cloudId: undefined } });
        if (args.name === "listJiraIssueTransitions") return { payload: { data: { transitions: [["11","To Do","new"],["21","In Progress","indeterminate"],["41","In QA","indeterminate"],["51","Done","done"]].map(([id,name,k]) => ({ id, name, to: { name, statusCategory: { key: k } } })) } } };
        if (tool === "atlassianUserInfo") return { payload: { data: { accountId: "j1", name: "Mitch Sandberg" } } };
        if (args.name === "listJiraIssueAssignableUsers") return { payload: { data: [] } };
        return { payload: { data: { ok: true } } };
      },
    },
  }[n] || null) };
  // the extension + helper
  const say = (x) => postMessage({ source: "qadesk-extension", ...x }, "*");
  addEventListener("message", async (e) => {
    const m = e.data; if (e.source !== window || m?.source !== "qadesk-page" || !helper) return;
    if (m.type === "hello") say({ type: "extension-ready" });
    else if (m.type === "bridge-hello") say({ type: "bridge-status", kind: "artifact", approved: true });
    else if (m.type === "code" && m.op === "preflight") {
      const bad = P.get("pf") === "bad";
      const checks = [
        { id: "claude", label: "Claude Code", status: "ok", detail: "Installed (2.1.337).", fix: "", blocks: [] },
        bad ? { id: "login", label: "Claude login", status: "fail", detail: "Claude Code isn't signed in.", fix: "Run claude in Terminal and sign in with /login using your claude.ai account.", blocks: ["auto"] } : { id: "login", label: "Claude login", status: "ok", detail: "Signed in.", fix: "", blocks: [] },
        { id: "chrome", label: "Claude in Chrome", status: "ok", detail: "Installed.", fix: "", blocks: [] },
        bad ? { id: "gh", label: "GitHub CLI", status: "warn", detail: "gh isn't signed in, so QA Desk can't read the ticket's code or deploys.", fix: "Run gh auth login.", blocks: ["code"] } : { id: "gh", label: "GitHub CLI", status: "ok", detail: "Signed in.", fix: "", blocks: [] },
      ];
      if (m.targetUrl) checks.push({ id: "target", label: "Site under test", status: "ok", detail: "answers", fix: "", blocks: [] });
      log({ preflight: m.targetUrl || "-" });
      say({ type: "code-result", reqId: m.reqId, ok: true, data: { ok: !bad, blocked: bad ? ["auto", "code"] : [], checks } });
    }
    // Results saved on this computer (~/.qa-desk/runs) only with ?history=1, so a walk-through doesn't depend on the machine.
    else if (m.type === "code" && m.op === "history" && P.get("history") !== "1") say({ type: "code-result", reqId: m.reqId, ok: true, data: { results: [] } });
    else if (m.type === "code" && (m.op === "history" || m.op === "evidence-file" || m.op === "testdata-schema" || m.op === "testdata-query")) { const r = await (await fetch("/__code", { method: "POST", body: JSON.stringify(m) })).json(); say(r); }
    // ?repocases=1: the repo has KAN-2's cases 1 and 2, case 1 with an older title; other tickets have no file.
    else if (m.type === "code" && m.op === "read" && P.get("repocases") && String(m.path).startsWith(".qa/cases/")) {
      const k = m.path.split("/").pop().replace(".json", ""), t = window.__bundle?.tickets.find((x) => x.ticket.key === k), cs = (t?.testcases?.cases || []).slice(0, 2).map((c, i) => (i === 0 ? { ...c, title: c.title + " (older wording)" } : c));
      say(k === "KAN-2" && cs.length ? { type: "code-result", reqId: m.reqId, ok: true, data: JSON.stringify(cs) } : { type: "code-result", reqId: m.reqId, ok: false, error: "HTTP 404: Not Found" });
    }
    else if (m.type === "code") say({ type: "code-result", reqId: m.reqId, ok: false, error: "no code in this test" });
    else if (m.type === "cancel") { log({ cancel: m.runId }); }
    else if (m.type === "continue") { log({ continue: m.runId }); await new Promise((r) => setTimeout(r, 150)); say({ type: "result", runId: m.runId, status: "pass", summary: "Signed in after your code.", testResult: { caseId: "KAN-1-TC1", ticket: "KAN-1", status: "pass", runner: "auto-qa", runId: m.runId, environment: "uat", finishedAt: new Date().toISOString(), summary: "Signed in after your code.", checks: [{ index: 1, status: "pass", observed: "Welcome back, Tester!" }], review: { state: "pending" } } }); }
    else if (m.type === "run") {
      log({ run: m.runId, mode: m.mode, env: m.environment, url: m.targetUrl, checks: m.testCase.checks.length });
      const tc = m.testCase;
      for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 120)); say({ type: "log", runId: m.runId, line: `[t] → chrome.computer step ${i + 1}` }); }
      const CX = "# in a fresh copy of sandyberg/qadesk-demo-app\n$ node --test test/cart.test.mjs\n✔ KAN-2: shipping is charged below the threshold (0.8ms)\n✔ KAN-2: totals add shipping (0.2ms)\nℹ tests 2\nℹ pass 2\nℹ fail 0\n→ exit 0 (0.2 s)";
      if (tc.kind === "cli") { await new Promise((r) => setTimeout(r, 150)); return say({ type: "result", runId: m.runId, status: "pass", summary: "All 2 checks passed.", testResult: { caseId: tc.id, ticket: tc.ticket, status: "pass", runner: m.mode === "guided" ? "guided" : "auto-qa", runId: m.runId, environment: m.environment, finishedAt: new Date().toISOString(), summary: "All 2 checks passed.", checks: [{ index: 1, status: m.mode === "guided" ? "unsure" : "pass", observed: "exit 0" }, { index: 2, status: m.mode === "guided" ? "unsure" : "pass", observed: 'output contains "ℹ fail 0"' }], transcript: CX, ...(m.mode === "guided" ? {} : { review: { state: "pending" } }) } }); }
      if (tc.kind !== "api") tc.checks.forEach((_, i) => say({ type: "evidence", runId: m.runId, index: i + 1, dataUrl: PNG }));
      const TX = "$ curl -i 'http://127.0.0.1:4181/flags.json'\n→ 200  application/json  (40 ms)\n{\n  \"features\": {\n    \"promo-codes\": { \"defaultValue\": false },\n    \"new-checkout-copy\": { \"defaultValue\": false }\n  }\n}";
      if (scenario === "handoff" && !window.__handedOff) { window.__handedOff = m.runId; say({ type: "handoff", runId: m.runId, step: 2, detail: "Type the 6-digit code from the email into \"Code\".", summary: "" }); return; }
      // ?real=1 (the demo video): KAN-2-TC1 fails the way the real shop does, $5.99 shipping on a $59.98 cart.
      const tc1 = P.get("real") && tc.id === "KAN-2-TC1", fail = /TC5/.test(tc.id) || tc1, at = tc1 ? 2 : 1;
      const checks = tc.checks.map((_, i) => ({ index: i + 1, status: m.mode === "guided" ? "unsure" : fail && i === at ? "fail" : i === 2 && /TC3/.test(tc.id) ? "unsure" : "pass", observed: fail && i === at ? (tc1 ? 'Shipping reads "$5.99", Total "$65.97"' : 'Shipping reads "$5.99", Total "$80.97"') : "As described." }));
      await new Promise((r) => setTimeout(r, 150));
      const why = tc1 ? "Shipping was charged on $59.98." : "Shipping was charged on $74.98.";
      say({ type: "result", runId: m.runId, status: fail ? "fail" : "pass", summary: fail ? why : "Looked right.", testResult: { caseId: tc.id, ticket: tc.ticket, status: fail ? "fail" : "pass", runner: m.mode === "guided" ? "guided" : "auto-qa", runId: m.runId, environment: m.environment, finishedAt: new Date().toISOString(), summary: fail ? why : "Looked right.", checks, ...(tc.kind === "api" ? { transcript: TX } : {}), ...(m.mode === "guided" ? {} : { review: { state: "pending" } }) } });
    }
  });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // For screenshots: show only one case (headless screenshots don't follow scrolling well).
  const only = (id) => { const st = document.createElement("style"); st.textContent = `.sec,.tcase:not(#${id}),.askc,.dhead .jctl{display:none!important}`; document.head.append(st); document.activeElement?.blur(); scrollTo(0, 0); };
  const click = (sel) => { const el = document.querySelector(sel); if (!el) { log({ missing: sel }); return; } el.click(); };
  addEventListener("load", async () => {
    const pre = document.createElement("pre"); pre.id = "__calls"; pre.style.display = "none"; document.body.append(pre);
    if (!scenario) return;
    await wait(900);
    const go = async (h) => { location.hash = h; await wait(500); };
    if (scenario === "manual") {
      await go("#KAN-2");
      click('[data-act="guided"][data-id="KAN-2-TC4"]'); await wait(150);
      click('[data-act="mark"][data-id="KAN-2-TC4"][data-i="0"][data-s="pass"]'); await wait(100);
      click('[data-act="mark"][data-id="KAN-2-TC4"][data-i="1"][data-s="fail"]'); await wait(100);
      const inp = document.querySelector('[data-note="KAN-2-TC4"][data-i="1"]'); inp.value = "Total reads $55.980000000000004"; inp.dispatchEvent(new Event("input", { bubbles: true })); await wait(100);
      if (P.get("save")) { click('[data-act="save-judge"][data-id="KAN-2-TC4"]'); await wait(800); click('[data-act="close"]'); await wait(200); const st = document.createElement("style"); st.textContent = ".sec,.tcase,.askc,.dtop,.banner{display:none!important}"; document.head.append(st); }
      else only("case-KAN-2-TC4");
    }
    if (scenario === "acct") { await go("#KAN-4"); await wait(300); if (P.get("find")) { click('[data-act="acct-find"][data-id="KAN-4-TC1"]'); await wait(1500); if (P.get("open")) document.querySelector("#case-KAN-4-TC1 details").open = true; } only("case-KAN-4-TC1"); }
    if (scenario === "linked") { await go("#KAN-2"); await wait(300); for (let i = 0; i < 2 && !document.querySelector(".gpanel"); i++) { document.querySelector('[data-act="glance"][data-id="built"]')?.click(); await wait(300); } const det = [...document.querySelectorAll(".gpanel details")].find((x) => /Code changes/.test(x.textContent)); if (det) { det.open = true; det.scrollIntoView({ block: "center" }); } }
    if (scenario === "pw") { await go("#KAN-2"); await wait(300); if (P.get("draft")) { click('[data-act="pw-draft"][data-id="KAN-2-TC1"]'); await wait(700); } only("case-KAN-2-TC1"); }
    if (scenario === "cli") { await go("#KAN-2"); if (P.get("run")) { click('[data-act="guided"][data-id="KAN-2-TC7"]'); await wait(1500); } only("case-KAN-2-TC7"); }
    if (scenario === "record") { await go("#KAN-2"); await wait(600); if (P.get("open")) { document.querySelector(P.get("known") ? '[data-act="record-fail"][data-run="r-KAN-2-TC3"]' : '[data-act="record-fail"]').click(); await wait(400); if (P.get("post")) { await wait(800); click('[data-act="post-fail"]'); await wait(1200); if (P.get("close")) { click('[data-act="close"]'); await wait(300); document.querySelector("#record")?.scrollIntoView(); } } } else document.querySelector("#record")?.scrollIntoView(); }
    if (scenario === "comment") { await go("#KAN-4"); await wait(600); document.querySelector("details.cmts").open = true; await wait(200); const t = document.querySelector("#tcmt"); t.value = "Promo code works in UAT. One question: should SAVE10 stack with free shipping?"; t.dispatchEvent(new Event("input", { bubbles: true })); if (P.get("post")) { click('[data-act="post-comment"]'); await wait(700); } document.querySelector("details.cmts").scrollIntoView({ block: "center" }); }
    if (scenario === "team-claim") { await go("#KAN-2"); await wait(400); click('[data-act="claim"]'); await wait(400); scrollTo(0, 0); }
    if (scenario === "team-warn") { await go("#KAN-4"); await wait(400); click('[data-act="auto"][data-id="KAN-4-TC1"]'); await wait(400); document.querySelector(".note.warn")?.scrollIntoView({ block: "center" }); }
    if (scenario === "guided") { await go("#KAN-2"); click('[data-act="guided"][data-id="KAN-2-TC3"]'); await wait(1200); only("case-KAN-2-TC3"); }
    if (scenario === "auto") { await go("#KAN-2"); click('[data-act="auto-all"]'); await wait(P.get("mid") ? 300 : 6000); only(P.get("mid") ? "case-KAN-2-TC1" : P.get("case") || "case-KAN-2-TC5");
      if (P.get("approve")) { click('[data-act="approve-run"]'); await wait(800); } if (P.get("review")) await go("#review"); }
    if (scenario === "rel") { await go("#releases"); if (P.get("smoke")) { const dd = document.querySelector("details.smoke"); if (dd) { dd.open = true; await wait(100); } if (P.get("smoke") === "text") click('[data-act="smoke-text"]'); await wait(200); dd?.scrollIntoView(); } }
    if (scenario === "done") { click('[data-act="filter"][data-g="done"]'); await wait(300); await go("#" + (P.get("key") || "KAN-1")); }
    if (scenario === "attn") { if (P.get("att")) { click(`[data-act="att"][data-att="${P.get("att")}"]`); await wait(300); } if (P.get("key")) { await go("#" + P.get("key")); await wait(300); } }
    if (scenario === "flags") { await go("#" + (P.get("key") || "KAN-4")); await wait(500); click('[data-act="glance"][data-id="envs"]'); await wait(300); document.querySelector(".glance")?.scrollIntoView(); }
    if (scenario === "allpass") { await go("#KAN-4"); await wait(500); only("allpass"); if (P.get("post")) { click('[data-act="update-tracker"]'); await wait(800); } }
    if (scenario === "api") { await go("#KAN-4"); await wait(300); if (P.get("go")) { click(`[data-act="${P.get("go")}"][data-id="KAN-4-TC3"]`); await wait(1500); } only("case-KAN-4-TC3"); document.querySelectorAll("#case-KAN-4-TC3 details").forEach((x) => (x.open = true)); }
    if (scenario === "runall") { await go("#review"); await wait(400); if (P.get("go")) { click('[data-act="auto-run-all"]'); await wait(Number(P.get("go"))); } }
    if (scenario === "pf") { await go("#KAN-2"); await wait(400); if (P.get("go")) { click('[data-act="auto"][data-id="KAN-2-TC3"]'); await wait(800); only("case-KAN-2-TC3"); } else { click('[data-act="setup"]'); await wait(300); } }
    if (scenario === "handoff") { await go("#KAN-1"); await wait(300); click('[data-act="auto"]'); await wait(1200); if (P.get("go")) { click('[data-act="handoff-continue"]'); await wait(900); } only(document.querySelector(".tcase .handoff, .tcase .verdict")?.closest(".tcase")?.id || "x"); }
    if (scenario === "explain") { await go("#KAN-4"); click('[data-act="explain"]'); await wait(600); }
    document.activeElement?.blur(); scrollTo(0, 0);
  });
})();
setInterval(() => { document.body && (document.body.dataset.sx = [scrollX, scrollY, document.documentElement.scrollWidth, document.documentElement.scrollHeight, innerWidth, innerHeight].join(",")); }, 200);
