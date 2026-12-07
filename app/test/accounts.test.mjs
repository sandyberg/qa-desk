import test from "node:test";
import assert from "node:assert/strict";
import { needsNoAccount, canFindAccount, accountQueryPrompt, accountPickPrompt, checkPlan, checkPick } from "../web/core/accounts.js";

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
  assert.deepEqual(checkPlan(plan).value.queries, [{ why: "fit", sql: "SELECT email FROM accounts LIMIT 5" }]);
  assert.match(checkPlan({ ...plan, queries: [{ sql: "UPDATE accounts SET status = 'active'" }] }).why, /isn't allowed: Only SELECT/);
  assert.match(checkPlan({ queries: plan.queries }).why, /what to check/);
  assert.match(checkPlan(null).why, /JSON/);
});

const results = [{ why: "fit", sql: "SELECT …", columns: ["email", "live"], rows: [["ada@test.example.com", 1], ["mo@test.example.com", 0]] }];

test("checkPick refuses accounts that aren't in the rows and answers with a password", () => {
  const ok = checkPick({ matches: [{ account: "ada@test.example.com", proof: [{ condition: "has a saved address", evidence: "live = 1" }] }], nearMisses: [{ account: "mo@test.example.com", fails: "live = 0: its address was removed" }] }, results);
  assert.equal(ok.ok, true);
  assert.equal(ok.value.matches[0].proof[0].evidence, "live = 1");
  assert.match(checkPick({ matches: [{ account: "made.up@test.example.com", proof: [] }] }, results).why, /made\.up.*isn't in the data/);
  assert.match(checkPick({ matches: [{ account: "ada@test.example.com", proof: [{ condition: "x", evidence: "password: hunter2" }] }] }, results).why, /password/);
  assert.match(checkPick({ matches: [] }, results).why, /didn't say why/);
  assert.equal(checkPick({ matches: [], none: "No account has more than 10 orders.", howToCreate: "Place orders in UAT." }, results).value.none, "No account has more than 10 orders.");
});

test("pick prompt shows each query's rows, errors and what can't be checked", () => {
  const p = accountPickPrompt({ skill: "S", testCase: tc, env: "uat", plan: { conditions: [{ condition: "can sign in", decidedBy: "status" }], cantCheck: ["cart is empty"] }, results: [...results, { why: "near", sql: "SELECT x", error: "no such column: x", columns: [], rows: [] }] });
  assert.match(p, /email \| live\nada@test\.example\.com \| 1/);
  assert.match(p, /Error: no such column: x/);
  assert.match(p, /Can't check from the data: cart is empty/);
});
