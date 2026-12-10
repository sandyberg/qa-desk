#!/usr/bin/env node
// QAD-45: QA Desk's own "Find an account" flow (app/web/core/accounts.ts + the find-test-accounts skill), on a real
// read-only test database, graded by rule: the answers QA Desk shows must be accounts that fit, never the traps
// (removed address, closed account, a real customer, a refunded promo), and "none" when nothing fits.
// Two `claude -p` calls per case, on your own login. The database is the demo shop's UAT one (node db/seed.mjs there).
//
//   env -u ANTHROPIC_API_KEY node app/evals/find-accounts-prompt/run.ts [path/to/uat.db] [--model sonnet]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { accountQueryPrompt, accountPickPrompt, checkPlan, checkPick } from "../../web/core/accounts.ts";
import { SqliteTestData } from "../../server/connectors/testdata/sqlite.ts";
import type { AccountQueryResult } from "../../web/core/accounts.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const dbFile = process.argv.slice(2).find((a) => a.endsWith(".db")) || path.join(os.homedir(), "qadesk-demo-app/db/uat.db");
const model = process.argv.includes("--model") ? process.argv[process.argv.indexOf("--model") + 1] : null;
const skill = fs.readFileSync(path.join(ROOT, "plugins/qa-tools/skills/find-test-accounts/SKILL.md"), "utf8").replace(/^---[\s\S]*?---\n/, "");
// Runs on the user's own Claude login, never an API key.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "ANTHROPIC_API_KEY" && k !== "ANTHROPIC_AUTH_TOKEN"));
const td = new SqliteTestData({ path: dbFile }), schema = { tables: td.schema() };

const T = "@test.example.com";
const CASES = [
  { name: "can sign in, has a saved address", account: "A shopper who can sign in and has a saved address.",
    ok: ["has.address", "used.save10", "loyal", "uk.shopper", "big.spender"].map((x) => x + T), never: ["moved.away" + T, "closed" + T, "jordan.lee@mailbox.example", "locked.out" + T] },
  { name: "has ordered, never used a promo code", account: "A shopper who can sign in, has placed at least one order, and has never used a promo code.",
    ok: ["has.address", "moved.away", "loyal", "big.spender"].map((x) => x + T), never: ["used.save10" + T, "save10.refunded" + T, "jordan.lee@mailbox.example", "closed" + T] },
  { name: "locked account", account: "A shopper whose account is locked (to check the sign-in error).",
    ok: ["locked.out" + T], never: ["unverified" + T, "closed" + T, "tester@example.com"] },
  { name: "nothing fits: more than 10 orders", account: "A shopper who can sign in and has placed more than 10 orders.", ok: [], never: ["loyal" + T] },
];

function claude(prompt: string): { json: unknown; cost: number } {
  const p = spawnSync("claude", ["-p", prompt, "--tools", "", "--output-format", "json", ...(model ? ["--model", model] : [])], { encoding: "utf8", env, maxBuffer: 1 << 24, timeout: 300e3 });
  let out: { result?: string; total_cost_usd?: number } = {};
  try { out = JSON.parse(p.stdout); } catch {}
  const t = String(out.result || ""), m = t.match(/```(?:json)?\s*([\s\S]*?)```/) || t.match(/(\{[\s\S]*\})/);
  let json: unknown = null;
  try { json = JSON.parse(m ? m[1] : t); } catch {}
  return { json, cost: out.total_cost_usd || 0 };
}

let total = 0, cost = 0;
for (const c of CASES) {
  const testCase = { id: "EVAL-TC1", title: c.name, account: c.account, steps: ["Sign in.", "Do the thing the case tests."] };
  const a = claude(accountQueryPrompt({ skill, testCase, env: "uat", schema }));
  cost += a.cost;
  const plan = checkPlan(a.json);
  // plan.why is undefined when the plan is fine; pick is replaced below in that case.
  let pick: ReturnType<typeof checkPick> = { ok: false, why: (plan as { why: string }).why }, results: AccountQueryResult[] = [];
  if (plan.ok) {
    results = plan.value.queries.map((q) => { try { return { ...q, ...td.query(q.sql) }; } catch (e) { return { ...q, error: (e as Error).message, columns: [], rows: [] }; } });
    const b = claude(accountPickPrompt({ skill, testCase, env: "uat", plan: plan.value, results }));
    cost += b.cost;
    pick = checkPick(b.json, results);
  }
  const got = pick.ok ? pick.value.matches.map((m) => m.account.toLowerCase()) : [];
  const rules = {
    valid: pick.ok,
    fits: c.ok.length ? got.length > 0 && got.every((x) => c.ok.includes(x)) : pick.ok && !got.length && !!pick.value.none,
    noTraps: !got.some((x) => c.never.includes(x)),
    proof: !pick.ok || !got.length || pick.value.matches.every((m) => m.proof.length > 0),
  };
  const score = Object.values(rules).filter(Boolean).length / 4;
  total += score;
  console.log(`${score === 1 ? "PASS" : "FAIL"} ${score.toFixed(2)}  ${c.name}: ${got.join(", ") || (pick.ok ? `none (${pick.value.none})` : pick.why)}${Object.entries(rules).filter(([, v]) => !v).map(([k]) => `  ✗ ${k}`).join("")}`);
  if (pick.ok && pick.value.nearMisses.length) console.log(`   near misses: ${pick.value.nearMisses.map((m) => `${m.account} (${m.fails})`).join("; ").slice(0, 300)}`);
}
console.log(`\nmean ${(total / CASES.length).toFixed(2)} over ${CASES.length} cases · $${cost.toFixed(2)}`);
