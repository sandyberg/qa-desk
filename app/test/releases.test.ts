import { test } from "node:test";
import assert from "node:assert/strict";
import { releases } from "../web/core/releases.ts";
import type { ReleaseItem } from "../web/core/releases.ts";

const base = { status: "In QA", done: false, inDev: false, passed: false, failures: 0, notRun: 0, total: 2, flags: [], attention: [] };
// Fixtures leave out fields releases() doesn't read (a deploy's url, a flag's text).
const T = (key: string, o: object) => ({ ...base, key, summary: key, ...o }) as ReleaseItem;
const promo = (qa: string, prod: string) => ({ key: "promo", qa: { state: qa, text: qa }, prod: { state: prod, text: prod === "partial" ? "On for 10% of users, off for everyone else" : prod } });

test("next release: code in QA's env, not in production; ready only when every ticket passed", () => {
  const r = releases([
    T("K-1", { qa: "on", prod: "off", passed: true }),
    T("K-2", { qa: "on", prod: "off", failures: 1 }),
    T("K-3", { qa: "on", prod: "off", inDev: true, status: "In Progress" }),
    T("K-4", { qa: "off", prod: "off" }), // not in QA's env yet: not in this release
    T("K-5", { qa: "on", prod: "on", passed: true }), // already shipped
  ], { qa: "UAT", prod: "Prod" });
  assert.deepEqual(r.next.items.map((t) => t.key), ["K-1", "K-2", "K-3"]);
  assert.equal(r.next.ready, false);
  assert.deepEqual(r.next.blockers, ["1 ticket is still in development", "1 ticket hasn't passed QA", "1 failure to record"]);
  assert.deepEqual(r.next.items.map((t) => t.qaLine.text), ["Passed by QA", "1 failure to record", "Still in development (In Progress)"]);
  const ok = releases([T("K-1", { qa: "on", prod: "off", passed: true })]);
  assert.equal(ok.next.ready, true);
  assert.equal(releases([]).next.ready, false);
});

test("flags to turn on when the next release ships", () => {
  const r = releases([T("K-1", { qa: "on", prod: "off", passed: true, flags: [promo("on", "partial")] })], { prod: "Prod" });
  assert.deepEqual(r.next.turnOn, [{ key: "promo", prodText: "On for 10% of users, off for everyone else", tickets: ["K-1"] }]);
});

test("released: grouped by the deploy that first carried each ticket, newest first; unknown deploy last", () => {
  const d1 = { repo: "o/r", sha: "aaa", createdAt: "2026-12-01" }, d2 = { repo: "o/r", sha: "bbb", createdAt: "2026-12-03" };
  const r = releases([
    T("K-1", { prod: "on", released: d1 }), T("K-2", { prod: "on", released: d2 }), T("K-3", { prod: "on", released: d2 }), T("K-4", { prod: "on", released: null }),
    T("K-5", { prod: "on", released: { ...d1, sha: "old", createdAt: "2026-01-01" } }),
  ], { since: "2026-09-01" });
  assert.deepEqual(r.released.map((g) => [g.deploy?.sha || "earlier", g.items.map((t) => t.key)]), [["bbb", ["K-2", "K-3"]], ["aaa", ["K-1"]], ["earlier", ["K-4"]]]);
});

test("can each flag go on in production", () => {
  const r = releases([
    T("K-1", { prod: "on", passed: true, flags: [promo("on", "off")] }),
    T("K-2", { prod: "off", qa: "on", flags: [promo("on", "off")] }),
    T("K-3", { prod: "on", passed: true, flags: [{ key: "gift", qa: { state: "on" }, prod: { state: "off", text: "Off" } }] }),
    T("K-4", { prod: "on", passed: true, flags: [{ key: "old", prod: { state: "on", text: "On" } }] }),
  ], { prod: "Prod" });
  const by = Object.fromEntries(r.flags.map((f) => [f.key, f]));
  assert.equal(by.gift.verdict, "ready");
  assert.equal(by.gift.why, "Every ticket behind it passed QA and is in Prod.");
  assert.equal(by.promo.verdict, "not-yet");
  assert.equal(by.promo.why, "K-2 hasn't passed QA and isn't in Prod yet.");
  assert.equal(by.old.verdict, "on");
});

test("waiting on a flag uses the Needs attention rule", () => {
  const r = releases([T("K-1", { prod: "on", attention: ["waiting-flag"] }), T("K-2", { prod: "on" })]);
  assert.deepEqual(r.waitingFlag.map((t) => t.key), ["K-1"]);
});

test("fix versions: off by default; on, names each deploy and lists shipped tickets without one", () => {
  const dep = { repo: "r", sha: "abc", createdAt: "2026-12-04T10:00:00Z" };
  const items = [
    T("K-1", { qa: "on", prod: "on", passed: true, done: true, released: dep, fixVersions: ["1.4"] }),
    T("K-2", { qa: "on", prod: "on", passed: true, done: true, released: dep, fixVersions: [] }),
    T("K-3", { qa: "on", prod: "on", passed: true, done: true, released: { ...dep, sha: "def" } }),
  ];
  const off = releases(items);
  assert.deepEqual(off.noFixVersion, []);
  assert.deepEqual(off.released[0].versions, []);
  const on = releases(items, { fixVersions: true });
  const g = on.released.find((x) => x.deploy!.sha === "abc")!;
  assert.deepEqual(g.versions, ["1.4"]);
  assert.deepEqual(on.noFixVersion.map((t) => [t.key, t.suggest]), [["K-2", "1.4"], ["K-3", null]]);
});
