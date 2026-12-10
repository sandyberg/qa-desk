// Prints the last promptfoo run per assertion (promptfoo's own table is per test, and one miss fails a whole test).
// Runs after `npm run eval`; reads evals/results/latest.json.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The parts of promptfoo's results file this reads.
interface ComponentResult {
  pass: boolean;
  reason?: string;
  assertion?: { metric?: string; type?: string };
}
interface EvalRow {
  cost?: number;
  error?: string;
  testCase?: { description?: string };
  gradingResult?: { componentResults?: ComponentResult[] };
}

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "results", "latest.json");
if (!fs.existsSync(file)) process.exit(0);
const data = JSON.parse(fs.readFileSync(file, "utf8"));
const results: EvalRow[] = data.results?.results || [];
let pass = 0, total = 0, cost = 0;
for (const r of results) {
  cost += r.cost || 0;
  const parts = r.gradingResult?.componentResults || [];
  const ok = parts.filter((c) => c.pass).length;
  pass += ok;
  total += parts.length;
  console.log(`${r.testCase?.description}: ${!parts.length && r.error ? `error: ${r.error}` : `${ok}/${parts.length}`}`);
  for (const c of parts.filter((x) => !x.pass)) console.log(`   ✗ ${c.assertion?.metric || c.assertion?.type}: ${String(c.reason).replace(/\s+/g, " ").slice(0, 200)}`);
}
console.log(`\nTotal: ${pass}/${total} assertions (${total ? Math.round((100 * pass) / total) : 0}%), writing cost $${cost.toFixed(2)} (grading not included)`);
