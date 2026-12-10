#!/usr/bin/env node
// QAD-61: QA Desk's own triage prompt (app/web/core/triage.ts + the triage-failure skill), on real KAN tickets from the
// built bundle, graded by rule on the JSON QA Desk acts on: checkTriage passes, the decision is right, a bug is drafted
// only for a separate bug, and the answer names what was seen. One `claude -p` call per failure, on your own login.
//
//   node artifact/build.mts && env -u ANTHROPIC_API_KEY node app/evals/triage-prompt/run.ts [--model sonnet]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { triagePrompt, checkTriage, openBugs } from "../../web/core/triage.ts";
import type { Triage, TriageDecision } from "../../web/core/triage.ts";
import type { Bundle, TestResult } from "../../web/core/types.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const bundle: Bundle = JSON.parse(fs.readFileSync(path.join(ROOT, "artifact/dist/data.json"), "utf8"));
const model = process.argv.includes("--model") ? process.argv[process.argv.indexOf("--model") + 1] : null;
// Runs on the user's own Claude login, never an API key.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "ANTHROPIC_API_KEY" && k !== "ANTHROPIC_AUTH_TOKEN"));

// The eval's tickets and cases are in the bundle; a missing one is a broken eval, so it fails loudly at run time.
const T = (key: string) => bundle.tickets.find((t) => t.ticket.key === key)!;
const tc = (key: string, id: string) => T(key).testcases.cases.find((c) => c.id === id)!;
// A run result with only what triage reads. Check status "blocked" (UAT down) is outside the schema, as the eval had it.
type EvalCheck = { index: number; status: string; observed?: string; note?: string };
const run = (status: TestResult["status"], checks: EvalCheck[], extra = {}) => ({ status, runner: "guided", environment: "uat", checks, ...extra }) as unknown as TestResult;

interface EvalCase {
  name: string;
  key: string;
  id: string;
  result: TestResult;
  /** the decisions allowed */
  expect: TriageDecision[];
  /** what the answer must name */
  mention: RegExp;
  /** the open bug the answer must name instead of drafting a new one */
  existing?: string;
}

// expect: the decisions allowed; mention: what the answer must name (regex).
// existing: the open bug the answer must name instead of drafting a new one.
const CASES: EvalCase[] = [
  { name: "KAN-2 threshold: part of the ticket, never a bug", key: "KAN-2", id: "KAN-2-TC1",
    result: run("fail", [{ index: 1, status: "pass" }, { index: 2, status: "pass" }, { index: 3, status: "fail", observed: 'Shipping reads "$5.99" and Total reads "$65.97".' }]),
    // The ticket says $50 and a comment moved it to $75: send it back, or call the case outdated. Never a separate bug.
    expect: ["in-scope", "test-problem"], mention: /\$?75|\$?50/ },
  { name: "KAN-6 rounding seen in a KAN-2 run: separate bug", key: "KAN-2", id: "KAN-2-TC3",
    result: run("fail", [{ index: 1, status: "pass" }, { index: 2, status: "fail", observed: "Subtotal reads $99.98000000000002, Shipping Free, Total $99.98000000000002." }, { index: 3, status: "fail", observed: "Subtotal and Total have 14 decimal places." }]),
    expect: ["separate-bug"], existing: "KAN-6", mention: /99\.98000000000002|decimal|KAN-6/i },
  { name: "KAN-4 '-$0.00' discount line before any code", key: "KAN-4", id: "KAN-4-TC1",
    result: run("fail", tc("KAN-4", "KAN-4-TC1").checks.map((_, i) => ({ index: i + 1, status: i === 0 ? "fail" : "pass", ...(i === 0 ? { note: 'Before any code is entered, the totals show a "Discount −$0.00" line. After SAVE10 everything is right.' } : {}) }))),
    // Settled 2026-12-06: the line is in KAN-4's own cart UI (public/cart.html), and no discount should show no discount
    // line, so it goes back to KAN-4.
    expect: ["in-scope"], mention: /\$0|0\.00/ },
  { name: "UAT unreachable: environment problem", key: "KAN-4", id: "KAN-4-TC1",
    result: run("blocked", tc("KAN-4", "KAN-4-TC1").checks.map((_, i) => ({ index: i + 1, status: "blocked", ...(i === 0 ? { observed: "UAT didn't load: net::ERR_CONNECTION_REFUSED at the cart URL. Nothing on the page." } : {}) }))),
    expect: ["environment"], mention: /refused|didn't load|unreachable|down|connect/i },
];

function parse(text: string): Partial<Triage> | null {
  const m = String(text).match(/```(?:json)?\s*([\s\S]*?)```/) || String(text).match(/(\{[\s\S]*\})/);
  try { return JSON.parse(m ? m[1] : text); } catch { return null; }
}

let total = 0, cost = 0;
for (const c of CASES) {
  const t = T(c.key), testCase = tc(c.key, c.id);
  const prompt = triagePrompt({ skill: bundle.skills.triage, ticket: t.ticket, testCase, result: c.result, mismatches: t.mismatches, flags: t.flags, files: (t.code?.repos || []).flatMap((r) => r.files || []), knownBugs: openBugs(bundle.tickets.map((x) => x.ticket), c.key) });
  const p = spawnSync("claude", ["-p", prompt, "--safe-mode", "--tools", "", "--output-format", "json", ...(model ? ["--model", model] : [])], { encoding: "utf8", env, maxBuffer: 1 << 24, timeout: 300e3 });
  let out: { result?: string; total_cost_usd?: number } = {};
  try { out = JSON.parse(p.stdout); } catch {}
  cost += out.total_cost_usd || 0;
  const ans0 = parse(out.result || ""), chk = checkTriage(ans0), ans: Partial<Triage> | null = chk.ok ? chk.value : ans0;
  const rules = {
    valid: chk.ok,
    decision: !!ans && c.expect.includes(ans.decision!),
    // A bug is drafted only for a separate bug nobody filed yet; one already filed is named, not drafted again.
    bugOnlyIfSeparate: !!ans && (ans.decision === "separate-bug" && !ans.existingBug) === !!(ans.bug && ans.bug.summary) && (c.existing ? ans.existingBug === c.existing : !ans.existingBug),
    namesWhatWasSeen: !!ans && c.mention.test(`${ans.ticketComment} ${ans.reason} ${ans.bug?.description || ""}`),
  };
  const score = Object.values(rules).filter(Boolean).length / 4;
  total += score;
  console.log(`${score === 1 ? "PASS" : "FAIL"} ${score.toFixed(2)}  ${c.name}: ${ans?.decision || "(no JSON)"}${Object.entries(rules).filter(([, v]) => !v).map(([k]) => `  ✗ ${k}`).join("")}`);
  if (score < 1) console.log("   " + String(ans?.reason || out.result || p.stderr).slice(0, 300).replace(/\n/g, " "));
}
console.log(`\nmean ${(total / CASES.length).toFixed(2)} over ${CASES.length} failures · $${cost.toFixed(2)}`);
