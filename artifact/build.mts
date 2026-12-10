// QAD-22: build the artifact version of QA Desk into artifact/dist/. No QA Desk server needed:
//  - the page: app/web/index.html and app.js, its code (app/web/main.ts and the shared core in app/web/core/, where
//    the analysis runs) bundled by esbuild;
//  - data.json: the config the page needs, the build-test-cases skill (plugins/qa-tools/skills/), the approved test cases
//    (app/data/testcases), and a snapshot of tickets, code and the checks, for viewers who aren't connected.
// The snapshot uses the same connectors and core as everything else (Jira or the Jira snapshot, gh, flag files).
import fs from "node:fs";
import path from "node:path";
import { buildConnectors } from "../app/server/connectors/index.ts";
import { TestCaseStore } from "../app/server/testcases/store.ts";
import { loadSkill } from "../app/server/features/build-test-cases.ts";
import { readTicketFiles } from "../app/server/features/ticket-files.ts";
import { analyzeMismatches } from "../app/web/core/mismatches.ts";
import { analyzeFlags } from "../app/web/core/flags.ts";
import { deployStatus } from "../app/web/core/deploys.ts";
import { envResolver } from "../app/web/core/envs.ts";
import { codeKeys } from "../app/web/core/jira.ts";
import { bundleWeb } from "../app/scripts/bundle-web.ts";
import { sampleReleases } from "../app/web/core/sample-releases.ts";
import type { Bundle, CodeLocation, DeploysByRepo, QaDeskConfig, SourceFile } from "../app/web/core/types.ts";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const APP = path.join(ROOT, "app");
const dist = path.join(ROOT, "artifact", "dist");
const config: QaDeskConfig = JSON.parse(fs.readFileSync(path.join(APP, "qadesk.config.json"), "utf8"));
const allow: { targetOrigins: string[] } = JSON.parse(fs.readFileSync(path.join(ROOT, "auto-qa", "config", "allowed-urls.json"), "utf8"));
const conn = buildConnectors(config, APP);
const store = new TestCaseStore({ dir: path.join(APP, "data", "testcases") });

const out: Bundle = {
  exportedAt: new Date().toISOString(),
  config: {
    projects: conn.projects,
    jira: { site: config.tracker.site, cloudId: config.tracker.cloudId },
    code: { repos: config.code.repos, deploys: config.code.deploys || {} },
    flags: { label: "GrowthBook (stand-in files)", repo: config.flags.repo, files: config.flags.repoFiles },
    targetOrigins: allow.targetOrigins,
    environments: config.environments,
    qa: config.qa,
    releases: config.releases || {},
    testData: { envs: (config.testData?.envs || []).filter((e) => e !== config.production && !/^prod/i.test(e)) }, // never production
  },
  skills: { buildTestCases: loadSkill(undefined, { strategyFile: config.qa?.testingStrategy && path.resolve(APP, config.qa.testingStrategy) }), triage: fs.readFileSync(path.join(ROOT, "plugins", "qa-tools", "skills", "triage-failure", "SKILL.md"), "utf8"), e2e: fs.readFileSync(path.join(ROOT, "plugins", "qa-tools", "skills", "e2e-tests", "SKILL.md"), "utf8").replace(/^---[\s\S]*?---\n/, ""), accounts: fs.readFileSync(path.join(ROOT, "plugins", "qa-tools", "skills", "find-test-accounts", "SKILL.md"), "utf8").replace(/^---[\s\S]*?---\n/, "") },
  tickets: [],
};

const allFlags = await conn.flags.listFlags();
const ENV = envResolver(config.environments);
const deploys: DeploysByRepo = {};
for (const repo of config.code.repos) deploys[repo] = await conn.code.deployments(repo).catch(() => ({}));
const envs = Object.keys(conn.flags.environments);
for (const project of conn.projects) {
  for (const t of await conn.tracker.listTickets(project)) {
    const ticket = (await conn.tracker.getTicket(t.key))!; // it was just listed
    let files: SourceFile[] = [], located: CodeLocation | null = null;
    try {
      located = await conn.code.locate(ticket.key, { extraRepos: ticket.links.repos, also: codeKeys(ticket, config.code?.linkedTickets) });
      // GitHub sometimes fails a call; one retry, then keep the error so the page says "unknown", not "no code".
      if (located.repos.some((r) => r.error)) located = await conn.code.locate(ticket.key, { extraRepos: ticket.links.repos, also: codeKeys(ticket, config.code?.linkedTickets) });
      for (const r of located.repos.filter((r) => r.error)) console.warn(`${ticket.key}: ${r.repo} unreadable (${r.error})`);
      files = await readTicketFiles(ticket, conn.code);
    } catch (e) {
      console.warn(`${ticket.key}: no code (${(e as Error).message})`);
    }
    const flags = analyzeFlags(ticket, allFlags, envs, files);
    const deploy = located ? await deployStatus(located, deploys, (r, ref, sha) => conn.code.includes(r, ref, sha), ENV.ids, { releaseEnv: ENV.id(config.production) || ENV.ids.at(-1) }) : null;
    out.tickets.push({
      ticket,
      mismatches: analyzeMismatches(ticket, files),
      deploy,
      flags: { environments: flags.environments, relevant: flags.relevant },
      code: {
        found: located?.found || false,
        repos: (located?.repos || []).map((r) => ({
          repo: r.repo,
          ...(r.error ? { error: r.error } : {}),
          commits: (r.commits || []).map(({ sha, message, merge }) => ({ sha, message, merge })),
          prs: (r.prs || []).map(({ number, title, state, url, headRefName }) => ({ number, title, state, url, headRefName })),
          files: (r.files || []).map(({ filename, status, viaPr }) => ({ filename, status, viaPr })),
        })),
      },
      // Approved cases come from the repo; drafts stay with each tester (db in the artifact).
      testcases: { cases: store.list(ticket.key).cases, drafts: [] },
    });
  }
}

// The public demo's made-up release history (releases.sampleHistory); a real team's history is computed in the page.
if (config.releases?.sampleHistory) out.sampleReleases = sampleReleases({ now: out.exportedAt });

const appJs = await bundleWeb(); // web/main.ts and web/core/, bundled by esbuild (before dist/ is cleared, in case it fails)
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
fs.copyFileSync(path.join(APP, "web", "index.html"), path.join(dist, "index.html"));
fs.writeFileSync(path.join(dist, "app.js"), appJs);
fs.writeFileSync(path.join(dist, "data.json"), JSON.stringify(out));
console.log(`built ${dist}: ${out.tickets.length} tickets, data.json ${(fs.statSync(path.join(dist, "data.json")).size / 1024).toFixed(1)} KB (Jira: ${conn.tracker.readOnly ? "snapshot" : "live"})`);
process.exit(0); // the Jira MCP client keeps a connection open
