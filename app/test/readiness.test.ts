// Release readiness rebuilt from Jira's changelog and the test runs: now and on a past release day.
import test from "node:test";
import assert from "node:assert/strict";
import { statusAt, caseStatsAt, readinessAt, snapshot, verdict, countStates, type TicketHistory } from "../web/core/readiness.ts";
import { sampleReleases } from "../web/core/sample-releases.ts";

const hist = [
  { at: "2026-11-01T10:00:00.000Z", from: "To Do", to: "In Progress" },
  { at: "2026-11-05T10:00:00.000Z", from: "In Progress", to: "In QA" },
  { at: "2026-11-09T10:00:00.000Z", from: "In QA", to: "Done" },
];
const T = (o: Partial<TicketHistory> = {}): TicketHistory => ({ key: "KAN-2", summary: "Free shipping", status: "Done", statusCategory: "done", statusHistory: hist, caseIds: ["KAN-2-TC1", "KAN-2-TC2"], runs: [], ...o });
const O = { qaStatuses: ["In QA"], doneStatuses: ["Ready for Release", "Done"] };

test("statusAt reads the changelog: before the first change, between changes, after the last, and now", () => {
  assert.equal(statusAt(T(), "2026-10-30T00:00:00.000Z"), "To Do");
  assert.equal(statusAt(T(), "2026-11-06T00:00:00.000Z"), "In QA");
  assert.equal(statusAt(T(), "2026-11-05T10:00:00.000Z"), "In QA"); // a change at that exact moment counts
  assert.equal(statusAt(T(), "2026-12-01T00:00:00.000Z"), "Done");
  assert.equal(statusAt(T(), null), "Done");
  assert.equal(statusAt(T({ statusHistory: [], status: "In QA" }), "2026-01-01T00:00:00.000Z"), "In QA"); // no history: current status
});

test("caseStatsAt counts each case's latest run that finished by then", () => {
  const runs = [
    { caseId: "KAN-2-TC1", status: "fail" as const, finishedAt: "2026-11-06T00:00:00.000Z" },
    { caseId: "KAN-2-TC1", status: "pass" as const, finishedAt: "2026-11-08T00:00:00.000Z" },
    { caseId: "KAN-2-TC2", status: "pass" as const, finishedAt: "2026-11-08T12:00:00.000Z" },
    { caseId: "OTHER-1-TC1", status: "fail" as const, finishedAt: "2026-11-01T00:00:00.000Z" },
  ];
  assert.deepEqual(caseStatsAt(["KAN-2-TC1", "KAN-2-TC2"], runs, "2026-11-07T00:00:00.000Z"), { total: 2, pass: 0, fail: 1, notRun: 1 });
  assert.deepEqual(caseStatsAt(["KAN-2-TC1", "KAN-2-TC2"], runs, null), { total: 2, pass: 2, fail: 0, notRun: 0 });
});

test("readinessAt: each state, judged at the moment asked", () => {
  const pass = (id: string, at: string) => ({ caseId: id, status: "pass" as const, finishedAt: at });
  const t = T({ runs: [pass("KAN-2-TC1", "2026-11-06T00:00:00.000Z"), { caseId: "KAN-2-TC2", status: "blocked", finishedAt: "2026-11-06T00:00:00.000Z" }, pass("KAN-2-TC2", "2026-11-08T00:00:00.000Z")] });
  assert.equal(readinessAt(t, "2026-11-02T00:00:00.000Z", O).state, "dev");
  assert.equal(readinessAt(t, "2026-11-05T12:00:00.000Z", O).state, "testing");
  assert.equal(readinessAt(t, "2026-11-07T00:00:00.000Z", O).state, "failing"); // blocked counts as failing
  assert.equal(readinessAt(t, null, O).state, "passed");
  // Closed in Jira with a case never passing: closed without a QA pass, even with a failure on record.
  const closed = T({ runs: [{ caseId: "KAN-2-TC1", status: "fail", finishedAt: "2026-11-06T00:00:00.000Z" }] });
  assert.deepEqual(readinessAt(closed, null, O), { state: "untested", status: "Done", total: 2, pass: 0, fail: 1, notRun: 1 });
  // No cases at all is never "passed".
  assert.equal(readinessAt(T({ caseIds: [] }), null, O).state, "untested");
  // A past status counts as done by name (config passTo or Done-like words), since Jira gives categories only for now.
  const rfr = T({ status: "In QA", statusCategory: "inprogress", statusHistory: [{ at: "2026-11-01T00:00:00.000Z", from: "In QA", to: "Ready for Release" }, { at: "2026-11-03T00:00:00.000Z", from: "Ready for Release", to: "In QA" }] });
  assert.equal(readinessAt(rfr, "2026-11-02T00:00:00.000Z", O).state, "untested");
  assert.equal(readinessAt(rfr, null, O).state, "testing");
});

test("snapshot and verdict: then vs now, ready only when every ticket passed", () => {
  const passed = T({ key: "KAN-1", runs: [{ caseId: "KAN-2-TC1", status: "pass", finishedAt: "2026-11-01T00:00:00.000Z" }, { caseId: "KAN-2-TC2", status: "pass", finishedAt: "2026-11-01T00:00:00.000Z" }] });
  const late = T({ key: "KAN-3", runs: [{ caseId: "KAN-2-TC1", status: "pass", finishedAt: "2026-11-20T00:00:00.000Z" }, { caseId: "KAN-2-TC2", status: "pass", finishedAt: "2026-11-20T00:00:00.000Z" }] });
  const s = snapshot("o/r@abc1234", "2026-11-10T00:00:00.000Z", { repo: "o/r", sha: "abc1234", createdAt: "2026-11-10T00:00:00.000Z", url: null }, [passed, late], O);
  assert.deepEqual(s.tickets.map((t) => [t.key, t.then.state, t.now.state]), [["KAN-1", "passed", "passed"], ["KAN-3", "untested", "passed"]]);
  assert.deepEqual(verdict(s), { ready: false, total: 2, passed: 1, share: 0.5, counts: { passed: 1, testing: 0, failing: 0, dev: 0, untested: 1 } });
  assert.equal(verdict({ tickets: [s.tickets[0]!] }).ready, true);
  assert.equal(verdict({ tickets: [] }).ready, false); // nothing to release isn't "ready"
  assert.deepEqual(countStates([]), { passed: 0, testing: 0, failing: 0, dev: 0, untested: 0 });
});

test("sample history is marked, reproducible, newest first, and never uses real-looking keys", () => {
  const a = sampleReleases({ now: "2026-12-10T00:00:00.000Z" }), b = sampleReleases({ now: "2026-12-10T00:00:00.000Z" });
  assert.deepEqual(a, b);
  assert.equal(a.length, 6);
  assert.ok(a.every((r) => r.sample === true && r.id.startsWith("sample@")));
  assert.ok(a.every((r, i) => i === 0 || String(r.at) < String(a[i - 1]!.at)));
  assert.ok(a.flatMap((r) => r.tickets).every((t) => /^DEMO-\d+$/.test(t.key)));
  for (const t of a.flatMap((r) => r.tickets)) for (const x of [t.then, t.now]) assert.equal(x.pass + x.fail + x.notRun, x.total);
  // The trend: the newest release passed more of its tickets than the oldest.
  assert.ok(verdict(a[0]!).share > verdict(a.at(-1)!).share);
});

test("runsThatCount keeps runs a person stands behind: by hand, guided, approved Auto QA; never waiting or rejected", async () => {
  const { runsThatCount } = await import("../web/core/readiness.ts");
  const r = (caseId: string, review?: string) => ({ caseId, status: "pass" as const, finishedAt: "2026-11-01T00:00:00.000Z", ...(review ? { review: { state: review } } : {}) });
  assert.deepEqual(runsThatCount([r("A"), r("B", "approved"), r("C", "pending"), r("D", "rejected")]).map((x) => x.caseId), ["A", "B"]);
});

test("orderReleases: the next release first, then past and sample releases newest first", async () => {
  const { orderReleases } = await import("../web/core/readiness.ts");
  const s = (id: string, at: string | null) => ({ id, at, deploy: null, versions: [], tickets: [] });
  assert.deepEqual(orderReleases(s("next", null), [s("old", "2026-10-01T00:00:00.000Z"), s("sample@1", "2026-11-15T00:00:00.000Z"), s("new", "2026-12-01T00:00:00.000Z")]).map((x) => x.id), ["next", "new", "sample@1", "old"]);
});
