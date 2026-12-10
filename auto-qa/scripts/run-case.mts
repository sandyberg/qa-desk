#!/usr/bin/env node
// Run QA Desk test cases with Auto QA from the terminal, without the extension: it starts the helper the way Chrome
// does (native messaging) and sends it one run per case. The same rules apply: only allowed URLs, the user's own
// claude.ai login, no API key. Used to test QA Desk itself (.qa/cases) and handy for any team's cases.
//
//   node auto-qa/scripts/run-case.mts <cases.json | case.json> [--mode auto|guided] [--only <id,id>] [--out <dir>]
//
// The file holds one case or an array of cases (test-case.schema.json). Each case needs `url` (or `--url`). Prints a
// line per check; writes <out>/<caseId>/result.json and check-<n>.jpg. Exits 1 if any case didn't pass.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { HelperMessage, TestCase, TestResult } from "../../app/web/core/types.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ALLOW: { pageOrigins: string[] } = JSON.parse(fs.readFileSync(path.join(HERE, "..", "config", "allowed-urls.json"), "utf8"));

const argv = process.argv.slice(2);
const opt = (name: string, dflt: string): string => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv.splice(i, 2)[1] : dflt; };
const mode = opt("mode", "auto");
const only = opt("only", "")?.split(",").filter(Boolean);
const url = opt("url", "");
const out = path.resolve(opt("out", path.join(os.homedir(), ".qa-desk", "cli-runs", new Date().toISOString().replace(/[:.]/g, "-"))));
const file = argv[0];
if (!file) {
  console.error("Usage: run-case.mts <cases.json> [--mode auto|guided] [--only <id,id>] [--url <start url>] [--out <dir>]");
  process.exit(2);
}
// One case, an array of cases, or { cases: [...] }.
const parsed: TestCase | TestCase[] | { cases?: TestCase[] } = JSON.parse(fs.readFileSync(file, "utf8"));
const cases = (Array.isArray(parsed) ? parsed : (parsed as { cases?: TestCase[] }).cases || [parsed as TestCase]).filter((c) => !only?.length || only.includes(c.id));
if (!cases.length) { console.error("No cases to run."); process.exit(2); }

const env = { ...process.env };
delete env.ANTHROPIC_API_KEY;
delete env.ANTHROPIC_AUTH_TOKEN;
const helper = spawn("node", [path.join(HERE, "..", "helper", "qa-helper.mts")], { stdio: ["pipe", "pipe", "inherit"], env });
const handlers = new Map<string, (m: HelperMessage) => void>();
let buf = Buffer.alloc(0);
helper.stdout.on("data", (c: Buffer) => {
  buf = Buffer.concat([buf, c]);
  while (buf.length >= 4) {
    const n = buf.readUInt32LE(0);
    if (buf.length < 4 + n) break;
    const m: HelperMessage = JSON.parse(String(buf.subarray(4, 4 + n)));
    buf = buf.subarray(4 + n);
    handlers.get((m as { runId?: string }).runId as string)?.(m); // messages without a runId match no handler
  }
});
const send = (m: Record<string, unknown>) => {
  const b = Buffer.from(JSON.stringify(m));
  const h = Buffer.alloc(4);
  h.writeUInt32LE(b.length);
  helper.stdin.write(Buffer.concat([h, b]));
};

/** How a case ended: the helper's result message, or an error or hand-off seen on the way. */
interface Outcome {
  status: string;
  summary?: string;
  costUsd?: number;
  testResult?: TestResult;
}

function run(tc: TestCase): Promise<Outcome> {
  const runId = `cli-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const dir = path.join(out, tc.id || runId);
  fs.mkdirSync(dir, { recursive: true });
  return new Promise<Outcome>((resolve) => {
    handlers.set(runId, (m) => {
      if (m.type === "log" && process.env.VERBOSE) console.log("   ", m.line);
      if (m.type === "evidence") fs.writeFileSync(path.join(dir, `check-${m.index}.jpg`), Buffer.from(m.dataUrl.split(",")[1], "base64"));
      if (m.type === "error") resolve({ status: "error", summary: m.message });
      if (m.type === "handoff") { send({ type: "cancel", runId }); resolve({ status: "blocked", summary: `Needs a tester: ${m.detail}` }); }
      if (m.type === "result") resolve(m);
    });
    // The helper trusts the extension for the page's origin; a terminal run uses the first allowed page origin.
    send({ type: "run", runId, pageOrigin: ALLOW.pageOrigins[0], testCase: tc, targetUrl: url || tc.url, mode, environment: tc.environment });
  }).then((res) => {
    fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify(res, null, 2));
    return res;
  });
}

let bad = 0;
for (const tc of cases) {
  process.stdout.write(`▶ ${tc.id}: ${tc.title}\n`);
  const t0 = Date.now();
  const res = await run(tc);
  const tr = res.testResult;
  const status = tr?.status || res.status;
  if (status !== "pass") bad++;
  console.log(`  ${status.toUpperCase()} in ${((Date.now() - t0) / 1000).toFixed(0)} s${res.costUsd ? `, $${res.costUsd.toFixed(2)}` : ""}: ${tr?.summary || res.summary || ""}`);
  for (const c of tr?.checks || []) console.log(`    ${c.index}. ${c.status.padEnd(7)} ${tc.checks[c.index - 1]?.check}\n               saw: ${c.observed || "-"}`);
}
console.log(`\n${cases.length - bad} of ${cases.length} passed. Results and screenshots: ${out}`);
helper.stdin.end();
process.exit(bad ? 1 : 0);
