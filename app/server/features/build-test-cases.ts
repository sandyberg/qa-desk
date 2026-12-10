// QAD-19: server side of the build-test-cases skill. Loads the skill from plugins/qa-tools/skills/build-test-cases/, gathers the
// ticket's context, runs Claude Code in the background, and stores the result as drafts. The prompt and the checks
// are shared with the page: web/core/build-test-cases.ts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { testCaseSchema } from "../testcases/validate.ts";
import { SYSTEM, buildPrompt, finalizeDrafts, generationSchema as schemaFor } from "../../web/core/build-test-cases.ts";
import { analyzeMismatches } from "../../web/core/mismatches.ts";
import { analyzeFlags } from "../../web/core/flags.ts";
import { readTicketFiles } from "./ticket-files.ts";
import type { BuildSkill, CaseFromClaude, Drafts } from "../../web/core/build-test-cases.ts";
import type { ClaudeRunner } from "../claude/claude-runner.ts";
import type { TestCaseStore } from "../testcases/store.ts";
import type { CodeConnector, Environment, FlagRow, FlagsConnector, SourceFile, Ticket } from "../../web/core/types.ts";

export interface BuildResult extends Drafts {
  summary: string;
  costUsd?: number;
  durationMs?: number;
  usedCode: string[];
  usedTests: string[];
}

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../plugins/qa-tools/skills/build-test-cases");

// The team's testing strategy comes from its setup (qa.testingStrategy in qadesk.config.json, a path relative to that
// file); the skill's own testing-strategy.md is the default for teams that haven't written one.
export function loadSkill(dir = SKILL_DIR, { strategyFile }: { strategyFile?: string | null } = {}): BuildSkill {
  const read = (f: string) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), "utf8") : "");
  const team = strategyFile && fs.existsSync(strategyFile) ? fs.readFileSync(strategyFile, "utf8") : "";
  return { instructions: read("SKILL.md"), strategy: team || read("testing-strategy.md"), schema: testCaseSchema };
}

export const generationSchema = () => schemaFor(testCaseSchema);
export { buildPrompt };

export async function buildTestCases(
  ticket: Ticket,
  { code, flags, store, runClaude, skill = loadSkill(), targetOrigins, environments = [] }: { code: Pick<CodeConnector, "locate" | "readFile">; flags: Pick<FlagsConnector, "listFlags" | "environments">; store: Pick<TestCaseStore, "list" | "listDrafts" | "addDrafts">; runClaude: ClaudeRunner; skill?: BuildSkill; targetOrigins?: string[]; environments?: Environment[] },
): Promise<BuildResult> {
  let files: SourceFile[] = [];
  try {
    files = await readTicketFiles(ticket, code);
  } catch {
    /* no code yet: the skill works from the ticket alone */
  }
  const mismatches = analyzeMismatches(ticket, files);
  const allFlags = await flags.listFlags().catch((): FlagRow[] => []);
  const flagInfo = analyzeFlags(ticket, allFlags, Object.keys(flags.environments || {}), files);
  const { cases: existing } = store.list(ticket.key);
  const prompt = buildPrompt({ skill, ticket, mismatches, flags: flagInfo, files, existing, targetOrigins, environments });

  const { output, costUsd, durationMs } = await runClaude<{ cases?: CaseFromClaude[]; summary?: string }>({ prompt, schema: generationSchema(), systemPrompt: SYSTEM });

  const taken = [...existing, ...store.listDrafts(ticket.key)].map((c) => c.id);
  const { drafts, rejected } = finalizeDrafts(ticket.key, output.cases, taken, testCaseSchema, environments);
  store.addDrafts(ticket.key, drafts);
  return { drafts, rejected, summary: output.summary || "", costUsd, durationMs, usedCode: files.filter((f) => !f.test).map((f) => f.filename), usedTests: files.filter((f) => f.test).map((f) => f.filename) };
}
