import test from "node:test";
import assert from "node:assert/strict";
import { needsNoAccount, canFindAccount, accountQueryPrompt, accountPickPrompt, checkPlan, checkPick } from "../web/core/accounts.ts";
import type { AccountQueryResult } from "../web/core/accounts.ts";

// Each check answers { ok: true, value } or { ok: false, why }; every test knows which one it expects.
const value = <T>(r: { ok: true; value: T } | { ok: false; why: string }) => (r as { value: T }).value;
const why = (r: { ok: true } | { ok: false; why: string }) => (r as { why: string }).why;

const tc = { id: "KAN-9-TC1", title: "Saved address is offered", account: "A shopper who can sign in and has a saved address.", steps: ["Sign in", "Open checkout"] };

test("which cases can look for an account", () => {
  assert.ok(needsNoAccount("Guest shopper: no sign-in needed. The cart is kept in this browser."));
  assert.ok(needsNoAccount("None: the flags endpoint is public."));
  assert.ok(!needsNoAccount(tc.account));
  assert.ok(canFindAccount(tc, "uat", ["uat"]));
  assert.ok(!canFindAccount(tc, "prod", ["uat"]));
  assert.ok(!canFindAccount({ ...tc, account: "Guest shopper" }, "uat", ["uat"]));
});

test("query prompt carries the skill, the account line and the schema with its comments", () => {
  const p = accountQueryPrompt({ skill: "SKILL", testCase: tc, env: "uat", schema: { tables: [{ name: "accounts", sql: "CREATE TABLE accounts (status TEXT -- only active can sign in\n)", rows: 12 }] } });
  assert.match(p, /## Skill: find-test-accounts\nSKILL/);
  assert.match(p, /Account it needs: A shopper who can sign in and has a saved address\./);
  assert.match(p, /only active can sign in\n\);  -- 12 rows/);
  assert.match(p, /never password, hash or token columns/);
});

test("checkPlan keeps only SELECT queries and needs conditions", () => {
  const plan = { conditions: [{ condition: "can sign in", decidedBy: "status" }], queries: [{ why: "fit", sql: "SELECT email FROM accounts LIMIT 5;" }] };
  assert.deepEqual(value(checkPlan(plan)).queries, [{ why: "fit", sql: "SELECT email FROM accounts LIMIT 5" }]);
  assert.match(why(checkPlan({ ...plan, queries: [{ sql: "UPDATE accounts SET status = 'active'" }] })), /isn't allowed: Only SELECT/);
  assert.match(why(checkPlan({ queries: plan.queries })), /what to check/);
  assert.match(why(checkPlan(null)), /JSON/);
});

const results = [{ why: "fit", sql: "SELECT …", columns: ["email", "live"], rows: [["ada@test.example.com", 1], ["mo@test.example.com", 0]] }] as AccountQueryResult[]; // no `truncated`: the prompt doesn't read it

test("checkPick refuses accounts that aren't in the rows and answers with a password", () => {
  const ok = checkPick({ matches: [{ account: "ada@test.example.com", proof: [{ condition: "has a saved address", evidence: "live = 1" }] }], nearMisses: [{ account: "mo@test.example.com", fails: "live = 0: its address was removed" }] }, results);
  assert.equal(ok.ok, true);
  assert.equal(value(ok).matches[0].proof[0].evidence, "live = 1");
  assert.match(why(checkPick({ matches: [{ account: "made.up@test.example.com", proof: [] }] }, results)), /made\.up.*isn't in the data/);
  assert.match(why(checkPick({ matches: [{ account: "ada@test.example.com", proof: [{ condition: "x", evidence: "password: hunter2" }] }] }, results)), /password/);
  assert.match(why(checkPick({ matches: [] }, results)), /didn't say why/);
  assert.equal(value(checkPick({ matches: [], none: "No account has more than 10 orders.", howToCreate: "Place orders in UAT." }, results)).none, "No account has more than 10 orders.");
});

test("pick prompt shows each query's rows, errors and what can't be checked", () => {
  const p = accountPickPrompt({ skill: "S", testCase: tc, env: "uat", plan: { conditions: [{ condition: "can sign in", decidedBy: "status" }], cantCheck: ["cart is empty"] }, results: [...results, { why: "near", sql: "SELECT x", error: "no such column: x", columns: [], rows: [] }] });
  assert.match(p, /email \| live\nada@test\.example\.com \| 1/);
  assert.match(p, /Error: no such column: x/);
  assert.match(p, /Can't check from the data: cart is empty/);
});
