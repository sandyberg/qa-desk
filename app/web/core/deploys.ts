// Is a ticket's change on each environment? Shared by the page and the build.
// `located`: code.locate() result. `deploys`: { repo: { env: { sha, ref, createdAt, url } } }.
// `includes(repo, ref, sha)`: async, true when ref is part of sha.
import type { CodeLocation, DeployStatus, DeploysByRepo, IncludesFn, ReleasedIn, RepoDeploys } from "./types.ts";

/** A git tag, for teams that tag releases (QAD-39). */
export interface GitTag {
  name: string;
  sha?: string;
  date?: string;
}

/** A ref that carries the ticket's change: one of its commits, or an open PR's branch. */
export interface TicketRef {
  repo: string;
  ref: string;
  kind: "commit" | "pr";
  pr?: number;
}

/** The refs that carry the ticket's change: its commits, or its open PRs' branches. */
/**
 * QAD-39: deploys from git tags, for teams that tag releases instead of using GitHub deployments.
 * @param tags     [{ name, sha, date }] (any order)
 * @param patterns { env: "v*" }  a glob per environment; * matches anything
 * @returns the same shape as GitHub deployments: { env: { sha, ref, createdAt, url, history: [{ sha, createdAt, url, ref }] } },
 *          the newest matching tag first.
 */
export function deploysFromTags(tags: GitTag[], patterns: Record<string, string> = {}, { history = 10 }: { history?: number } = {}): RepoDeploys {
  const out: RepoDeploys = {};
  const sorted = ([...tags].filter((t) => t.sha && t.date) as Required<GitTag>[]).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  for (const [env, glob] of Object.entries(patterns)) {
    const re = new RegExp("^" + String(glob).split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
    const hits = sorted.filter((t) => re.test(t.name));
    if (!hits.length) continue;
    out[env] = { sha: hits[0]!.sha, ref: hits[0]!.name, createdAt: hits[0]!.date, url: null, history: hits.slice(0, history).map((t) => ({ sha: t.sha, createdAt: t.date, url: null, ref: t.name })) };
  }
  return out;
}

export function ticketRefs(located: CodeLocation | null | undefined): TicketRef[] {
  const out: TicketRef[] = [];
  for (const r of (located?.repos || []).filter((r) => !r.error)) {
    for (const c of r.commits || []) if (!c.merge) out.push({ repo: r.repo, ref: c.sha, kind: "commit" });
    for (const p of r.prs || []) if (p.state === "OPEN" && p.headRefName) out.push({ repo: r.repo, ref: p.headRefName, kind: "pr", pr: p.number });
  }
  return out;
}

/**
 * Per environment (only the ids in `only`, when given): "on" (every ref is deployed), "partly", "off", or "none" (the ticket has no code yet).
 * @returns { env: { state, sha, createdAt, url } }
 */
export async function deployStatus(located: CodeLocation | null | undefined, deploys: DeploysByRepo, includes: IncludesFn, only: string[] | null = null, { releaseEnv = null }: { releaseEnv?: string | null } = {}): Promise<DeployStatus> {
  const refs = ticketRefs(located);
  // A repo we couldn't read isn't "no code": say nothing rather than a wrong "none".
  if (!refs.length && (located?.repos || []).some((r) => r.error)) return {};
  const envs = [...new Set(Object.values(deploys || {}).flatMap((d) => Object.keys(d)))].filter((e) => !only || only.includes(e));
  const out: DeployStatus = {};
  for (const env of envs) {
    const relevant = refs.filter((r) => deploys[r.repo]?.[env]);
    if (!refs.length) { out[env] = { state: "none" }; continue; }
    if (!relevant.length) { out[env] = { state: "off" }; continue; }
    const hits = await Promise.all(relevant.map((r) => includes(r.repo, r.ref, deploys[r.repo]![env]!.sha).catch(() => false)));
    const n = hits.filter(Boolean).length;
    const d = deploys[relevant[0]!.repo]![env]!;
    out[env] = { state: n === relevant.length ? "on" : n ? "partly" : "off", sha: d.sha, createdAt: d.createdAt, url: d.url };
    if (env === releaseEnv && out[env]!.state === "on") out[env]!.released = await releasedIn(relevant, deploys, env, includes);
  }
  return out;
}

/**
 * The deploy to `env` that first carried every one of the ticket's refs: the release it shipped in.
 * Per repo, the oldest deploy in history that includes all that repo's refs; across repos, the latest of those.
 * null when history doesn't reach back far enough. @returns { repo, sha, createdAt, url } | null
 */
export async function releasedIn(refs: TicketRef[], deploys: DeploysByRepo, env: string, includes: IncludesFn): Promise<ReleasedIn | null> {
  let last: ReleasedIn | null = null;
  for (const repo of [...new Set(refs.map((r) => r.repo))]) {
    const mine = refs.filter((r) => r.repo === repo), hist = [...(deploys[repo]?.[env]?.history || [])].reverse(); // oldest first
    let hit: ReleasedIn | null = null;
    for (const h of hist) {
      const all = await Promise.all(mine.map((r) => includes(repo, r.ref, h.sha).catch(() => false)));
      if (all.every(Boolean)) { hit = { repo, sha: h.sha, createdAt: h.createdAt, url: h.url || null }; break; }
    }
    if (!hit) return null;
    if (!last || String(hit.createdAt) > String(last.createdAt)) last = hit;
  }
  return last;
}
