import test from "node:test";
import assert from "node:assert/strict";
import { triagePrompt, checkTriage } from "../web/core/triage.ts";
import type { Triage } from "../web/core/triage.ts";
import type { Ticket, TestCase, TestResult } from "../web/core/types.ts";

// Fixtures carry only what triage reads.
type TicketRow = Pick<Ticket, "key" | "summary" | "type" | "status" | "statusCategory">;
// checkTriage answers { ok: true, value } or { ok: false, error }; these tests expect the first.
const value = (r: ReturnType<typeof checkTriage>) => (r as { value: Triage }).value;

const ticket = { key: "KAN-2", summary: "Free shipping", type: "Story", status: "In QA", description: "d", acceptanceCriteria: ["Shipping is Free at $50"], comments: [] } as object as Ticket;
const tc = { id: "KAN-2-TC1", title: "Threshold", covers: [1], account: "Guest", steps: ["Add $50 of goods"], checks: [{ check: "Shipping reads Free", guards: "Charging shipping" }] } as object as TestCase;
const result = { status: "fail", runner: "manual", environment: "uat", checks: [{ index: 1, status: "fail", observed: "$5.99" }] } as object as TestResult;

test("triage prompt carries the skill, the failing step and the criteria", () => {
  const p = triagePrompt({ skill: "---\nname: t\n---\nSKILL", ticket, testCase: tc, result });
  assert.match(p, /^SKILL/);
  assert.match(p, /1\. Add \$50 of goods[\s\S]*\[FAIL\] Shipping reads Free \(guards against: Charging shipping\)\n {3}Observed: \$5\.99/);
  assert.match(p, /1\. Shipping is Free at \$50/);
});

test("triage prompt puts the tester's note before what Claude observed", () => {
  const guided = { ...result, runner: "guided", checks: [{ index: 1, status: "fail", observed: "As described.", note: "Total did not change" }] } as TestResult;
  const p = triagePrompt({ skill: "S", ticket, testCase: tc, result: guided });
  assert.match(p, /\[FAIL\] Shipping reads Free[^\n]*\n {3}Tester noted: Total did not change\n {3}Claude observed: As described\./);
});

test("checkTriage requires a bug draft only for separate bugs", () => {
  assert.equal(checkTriage({ decision: "in-scope", reason: "AC 1", ticketComment: "c" }).ok, true);
  assert.equal(checkTriage({ decision: "separate-bug", reason: "r", ticketComment: "c" }).ok, false);
  assert.equal(checkTriage({ decision: "nope", reason: "r", ticketComment: "c" }).ok, false);
  const ok = checkTriage({ decision: "in-scope", reason: "r", ticketComment: "c", bug: { summary: "xxxxx", description: "d" } });
  assert.equal(value(ok).bug, null);
});

test("an open bug already filed: separate-bug with existingBug needs no new draft", async () => {
  const { checkTriage, openBugs, triagePrompt } = await import("../web/core/triage.ts");
  const base = { decision: "separate-bug", reason: "r", ticketComment: "c" };
  assert.equal(value(checkTriage({ ...base, existingBug: "KAN-6" })).existingBug, "KAN-6");
  assert.equal(value(checkTriage({ ...base, existingBug: "KAN-6", bug: { summary: "dup bug", description: "x" } })).bug, null);
  assert.equal(checkTriage({ ...base, existingBug: "not a key" }).ok, false);
  assert.equal(value(checkTriage({ ...base, decision: "in-scope", existingBug: "KAN-6" })).existingBug, null);
  const tickets = [{ key: "K-1", summary: "Cart", type: "Story", statusCategory: "inprogress" }, { key: "K-6", summary: "Bug: totals", type: "Task", status: "In Progress", statusCategory: "inprogress" }, { key: "K-7", summary: "x", type: "Bug", status: "Done", statusCategory: "done" }] as TicketRow[];
  assert.deepEqual(openBugs(tickets, "K-1"), [{ key: "K-6", summary: "Bug: totals", status: "In Progress" }]);
  const p = triagePrompt({ skill: "", ticket: { key: "K-1", summary: "s", type: "Story", status: "In QA", description: "", acceptanceCriteria: [], comments: [] } as object as Ticket, testCase: { id: "K-1-TC1", steps: [], checks: [] } as object as TestCase, result: { status: "fail", checks: [] } as object as TestResult, knownBugs: openBugs(tickets, "K-1") });
  assert.match(p, /## Open bugs already filed in this project\n- K-6 \(In Progress\): Bug: totals/);
});
