// What the evals share: QA Desk's own pipeline for writing test cases (ticket from the snapshot, code through gh, flags,
// the skill text, Claude on the tester's login) and the ticket text the grader reads.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SnapshotTracker } from "../server/connectors/tracker/snapshot.ts";
import { GithubGhCode } from "../server/connectors/code/github-gh.ts";
import { GrowthBookStubFlags } from "../server/connectors/flags/growthbook-stub.ts";
import { TestCaseStore } from "../server/testcases/store.ts";
import { buildTestCases } from "../server/features/build-test-cases.ts";
import { makeClaudeRunner } from "../server/claude/claude-runner.ts";
import { TESTS } from "./build-test-cases.tests.ts";
import type { QaDeskConfig, Ticket, TestCase, CodeLocation } from "../web/core/types.ts";
import type { BuildResult } from "../server/features/build-test-cases.ts";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config: QaDeskConfig = JSON.parse(fs.readFileSync(path.join(APP, "qadesk.config.json"), "utf8"));
export const targetOrigins: string[] = JSON.parse(fs.readFileSync(path.join(APP, "..", "auto-qa", "config", "allowed-urls.json"), "utf8")).targetOrigins;
const tracker = new SnapshotTracker({ dir: path.join(APP, config.tracker.snapshotDir!), site: config.tracker.site });
const code = new GithubGhCode({ repos: config.code.repos, deploys: config.code.deploys });
const flags = new GrowthBookStubFlags({ environments: config.flags.environments, baseDir: APP });
export const runClaude = makeClaudeRunner();
const noCode = { locate: async (): Promise<CodeLocation> => ({ found: false, repos: [] }), readFile: async () => "" };

/** Writes test cases for one eval test, exactly as QA Desk would. */
/** One eval test's answer: the cases QA Desk wrote, and what it cost. */
export interface Generated {
  ticket: Ticket;
  summary: string;
  cases: TestCase[];
  rejected: BuildResult["rejected"];
  costUsd: number;
  durationMs?: number;
}

export async function generate(name: string): Promise<Generated> {
  const t = TESTS.find((x) => x.name === name);
  if (!t) throw new Error(`no eval test named ${name}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qadesk-eval-"));
  try {
    fs.mkdirSync(path.join(dir, "testcases"));
    const store = new TestCaseStore({ dir: path.join(dir, "testcases") });
    const ticket = t.ticket ? structuredClone(t.ticket) : (await tracker.getTicket(name))!; // the snapshot has every eval ticket
    const gen = await buildTestCases(ticket, { code: t.ticket ? noCode : code, flags, store, runClaude, targetOrigins, environments: config.environments });
    return { ticket, summary: gen.summary, cases: gen.drafts, rejected: gen.rejected, costUsd: gen.costUsd || 0, durationMs: gen.durationMs };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** The ticket as the grader sees it: what the writer saw, minus the code and flags. */
export function ticketText(ticket: Ticket): string {
  return `${ticket.key}: ${ticket.summary}
Acceptance criteria:
${ticket.acceptanceCriteria.map((a, i) => `${i + 1}. ${a}`).join("\n")}
Environments named in the ticket: ${Object.entries(ticket.links?.envs || {}).map(([k, v]) => `${k} ${v}`).join(", ") || "(none)"}
Comments:
${(ticket.comments || []).map((c) => `- ${c.author} (${c.created}): ${c.body.replace(/\s+/g, " ")}`).join("\n") || "(none)"}`;
}
