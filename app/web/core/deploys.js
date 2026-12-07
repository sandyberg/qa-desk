// Is a ticket's change on each environment? Shared by the page and the build.
// `located`: code.locate() result. `deploys`: { repo: { env: { sha, ref, createdAt, url } } }.
// `includes(repo, ref, sha)`: async, true when ref is part of sha.

/** The refs that carry the ticket's change: its commits, or its open PRs' branches. */
/**
 * QAD-39: deploys from git tags, for teams that tag releases instead of using GitHub deployments.
 * @param tags     [{ name, sha, date }] (any order)
 * @param patterns { env: "v*" }  a glob per environment; * matches anything
 * @returns the same shape as GitHub deployments: { env: { sha, ref, createdAt, url, history: [{ sha, createdAt, url, ref }] } },
 *          the newest matching tag first.
 */
export function deploysFromTags(tags, patterns = {}, { history = 10 } = {}) {
  const out = {};
  const sorted = [...tags].filter((t) => t.sha && t.date).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  for (const [env, glob] of Object.entries(patterns)) {
    const re = new RegExp("^" + String(glob).split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
    const hits = sorted.filter((t) => re.test(t.name));
    if (!hits.length) continue;
    out[env] = { sha: hits[0].sha, ref: hits[0].name, createdAt: hits[0].date, url: null, history: hits.slice(0, history).map((t) => ({ sha: t.sha, createdAt: t.date, url: null, ref: t.name })) };
  }
  return out;
}

export function ticketRefs(located) {
  const out = [];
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
export async function deployStatus(located, deploys, includes, only = null, { releaseEnv = null } = {}) {
  const refs = ticketRefs(located);
  // A repo we couldn't read isn't "no code": say nothing rather than a wrong "none".
  if (!refs.length && (located?.repos || []).some((r) => r.error)) return {};
  const envs = [...new Set(Object.values(deploys || {}).flatMap((d) => Object.keys(d)))].filter((e) => !only || only.includes(e));
  const out = {};
  for (const env of envs) {
    const relevant = refs.filter((r) => deploys[r.repo]?.[env]);
    if (!refs.length) { out[env] = { state: "none" }; continue; }
    if (!relevant.length) { out[env] = { state: "off" }; continue; }
    const hits = await Promise.all(relevant.map((r) => includes(r.repo, r.ref, deploys[r.repo][env].sha).catch(() => false)));
    const n = hits.filter(Boolean).length;
    const d = deploys[relevant[0].repo][env];
    out[env] = { state: n === relevant.length ? "on" : n ? "partly" : "off", sha: d.sha, createdAt: d.createdAt, url: d.url };
    if (env === releaseEnv && out[env].state === "on") out[env].released = await releasedIn(relevant, deploys, env, includes);
  }
  return out;
}

/**
 * The deploy to `env` that first carried every one of the ticket's refs: the release it shipped in.
 * Per repo, the oldest deploy in history that includes all that repo's refs; across repos, the latest of those.
 * null when history doesn't reach back far enough. @returns { repo, sha, createdAt, url } | null
 */
export async function releasedIn(refs, deploys, env, includes) {
  let last = null;
  for (const repo of [...new Set(refs.map((r) => r.repo))]) {
    const mine = refs.filter((r) => r.repo === repo), hist = [...(deploys[repo]?.[env]?.history || [])].reverse(); // oldest first
    let hit = null;
    for (const h of hist) {
      const all = await Promise.all(mine.map((r) => includes(repo, r.ref, h.sha).catch(() => false)));
      if (all.every(Boolean)) { hit = { repo, sha: h.sha, createdAt: h.createdAt, url: h.url || null }; break; }
    }
    if (!hit) return null;
    if (!last || String(hit.createdAt) > String(last.createdAt)) last = hit;
  }
  return last;
}
