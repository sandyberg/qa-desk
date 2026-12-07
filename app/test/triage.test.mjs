import test from "node:test";
import assert from "node:assert/strict";
import { triagePrompt, checkTriage } from "../web/core/triage.js";

const ticket = { key: "KAN-2", summary: "Free shipping", type: "Story", status: "In QA", description: "d", acceptanceCriteria: ["Shipping is Free at $50"], comments: [] };
const tc = { id: "KAN-2-TC1", title: "Threshold", covers: [1], account: "Guest", steps: ["Add $50 of goods"], checks: [{ check: "Shipping reads Free", guards: "Charging shipping" }] };
const result = { status: "fail", runner: "manual", environment: "uat", checks: [{ index: 1, status: "fail", observed: "$5.99" }] };

test("triage prompt carries the skill, the failing step and the criteria", () => {
  const p = triagePrompt({ skill: "---\nname: t\n---\nSKILL", ticket, testCase: tc, result });
  assert.match(p, /^SKILL/);
  assert.match(p, /1\. Add \$50 of goods[\s\S]*\[FAIL\] Shipping reads Free \(guards against: Charging shipping\)\n {3}Observed: \$5\.99/);
  assert.match(p, /1\. Shipping is Free at \$50/);
});

test("triage prompt puts the tester's note before what Claude observed", () => {
  const guided = { ...result, runner: "guided", checks: [{ index: 1, status: "fail", observed: "As described.", note: "Total did not change" }] };
  const p = triagePrompt({ skill: "S", ticket, testCase: tc, result: guided });
  assert.match(p, /\[FAIL\] Shipping reads Free[^\n]*\n {3}Tester noted: Total did not change\n {3}Claude observed: As described\./);
});

test("checkTriage requires a bug draft only for separate bugs", () => {
  assert.equal(checkTriage({ decision: "in-scope", reason: "AC 1", ticketComment: "c" }).ok, true);
  assert.equal(checkTriage({ decision: "separate-bug", reason: "r", ticketComment: "c" }).ok, false);
  assert.equal(checkTriage({ decision: "nope", reason: "r", ticketComment: "c" }).ok, false);
  const ok = checkTriage({ decision: "in-scope", reason: "r", ticketComment: "c", bug: { summary: "xxxxx", description: "d" } });
  assert.equal(ok.value.bug, null);
});

test("an open bug already filed: separate-bug with existingBug needs no new draft", async () => {
  const { checkTriage, openBugs, triagePrompt } = await import("../web/core/triage.js");
  const base = { decision: "separate-bug", reason: "r", ticketComment: "c" };
  assert.equal(checkTriage({ ...base, existingBug: "KAN-6" }).value.existingBug, "KAN-6");
  assert.equal(checkTriage({ ...base, existingBug: "KAN-6", bug: { summary: "dup bug", description: "x" } }).value.bug, null);
  assert.equal(checkTriage({ ...base, existingBug: "not a key" }).ok, false);
  assert.equal(checkTriage({ ...base, decision: "in-scope", existingBug: "KAN-6" }).value.existingBug, null);
  const tickets = [{ key: "K-1", summary: "Cart", type: "Story", statusCategory: "inprogress" }, { key: "K-6", summary: "Bug: totals", type: "Task", status: "In Progress", statusCategory: "inprogress" }, { key: "K-7", summary: "x", type: "Bug", status: "Done", statusCategory: "done" }];
  assert.deepEqual(openBugs(tickets, "K-1"), [{ key: "K-6", summary: "Bug: totals", status: "In Progress" }]);
  const p = triagePrompt({ skill: "", ticket: { key: "K-1", summary: "s", type: "Story", status: "In QA", description: "", acceptanceCriteria: [], comments: [] }, testCase: { id: "K-1-TC1", steps: [], checks: [] }, result: { status: "fail", checks: [] }, knownBugs: openBugs(tickets, "K-1") });
  assert.match(p, /## Open bugs already filed in this project\n- K-6 \(In Progress\): Bug: totals/);
});
