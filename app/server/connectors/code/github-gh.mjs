// Code-location connector backed by the GitHub CLI (`gh`), using the user's own `gh auth`.
// For a ticket key, finds commits, PRs and branches that mention it, plus the files they touched.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ISSUE_KEY } from "../tracker/normalize.mjs";
import { deploysFromTags } from "../../../web/core/deploys.js";

const run = promisify(execFile);
const REPO = /^[\w.-]+\/[\w.-]+$/;
const CACHE_MS = 60_000;

export class GithubGhCode {
  constructor({ repos = [], gh = "gh", deploys = {} } = {}) {
    this.name = "github-gh";
    this.deploys = deploys; // { source: "deployments" (default) | "tags", tags: { env: "v*" } }
    this.repos = repos.filter((r) => REPO.test(r));
    this.gh = gh;
    this.cache = new Map();
  }

  async #gh(args) {
    const { stdout } = await run(this.gh, args, { maxBuffer: 20 * 1024 * 1024, timeout: 30_000 });
    return stdout;
  }

  async #cached(key, fn) {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    const value = await fn();
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  async status() {
    try {
      await this.#gh(["auth", "status"]);
      return { connector: this.name, connected: true, repos: this.repos };
    } catch (e) {
      return { connector: this.name, connected: false, error: "gh is not signed in (run `gh auth login`)", repos: this.repos };
    }
  }

  #commits(repo) {
    return this.#cached(`commits:${repo}`, async () => {
      const out = await this.#gh(["api", `repos/${repo}/commits?per_page=100`, "--paginate", "--jq", ".[] | {sha, message: .commit.message, date: .commit.author.date, author: .commit.author.name, url: .html_url}"]);
      return out.split("\n").filter(Boolean).map((l) => JSON.parse(l));
    });
  }

  #prs(repo) {
    return this.#cached(`prs:${repo}`, async () => {
      const out = await this.#gh(["pr", "list", "-R", repo, "--state", "all", "--limit", "200", "--json", "number,title,headRefName,state,url,mergedAt,isDraft,body"]);
      return JSON.parse(out);
    });
  }

  #branches(repo) {
    return this.#cached(`branches:${repo}`, async () => {
      const out = await this.#gh(["api", `repos/${repo}/branches?per_page=100`, "--paginate", "--jq", ".[].name"]);
      return out.split("\n").filter(Boolean);
    });
  }

  #files(repo, sha) {
    return this.#cached(`files:${repo}:${sha}`, async () => {
      const out = await this.#gh(["api", `repos/${repo}/commits/${sha}`, "--jq", ".files[] | {filename, status, additions, deletions}"]);
      return out.split("\n").filter(Boolean).map((l) => JSON.parse(l));
    });
  }

  #prFiles(repo, number) {
    return this.#cached(`prfiles:${repo}:${number}`, async () => {
      const out = await this.#gh(["api", `repos/${repo}/pulls/${number}/files?per_page=100`, "--jq", ".[] | {filename, status, additions, deletions}"]);
      return out.split("\n").filter(Boolean).map((l) => JSON.parse(l));
    });
  }

  /** Where is the code for this ticket? */
  // `also`: linked tickets whose code counts as this ticket's (QAD-39); what they bring is marked `via` that key.
  async locate(key, { extraRepos = [], also = [] } = {}) {
    if (!ISSUE_KEY.test(key)) throw new Error(`Bad issue key: ${key}`);
    const keys = [key, ...also.filter((k) => ISSUE_KEY.test(k) && k !== key)].slice(0, 11);
    const res = keys.map((k) => [k, new RegExp(`(^|[^A-Z0-9])${k}(?![0-9])`, "i")]);
    const which = (...texts) => res.find(([, re]) => texts.some((t) => re.test(t || "")))?.[0];
    const mentions = { test: (t) => !!which(t) };
    const via = (k) => (k && k !== key ? { via: k } : {});
    const repos = [...new Set([...this.repos, ...extraRepos.filter((r) => REPO.test(r))])];
    const results = [];
    for (const repo of repos) {
      try {
        const [commits, prs, branches] = await Promise.all([this.#commits(repo), this.#prs(repo), this.#branches(repo)]);
        // A merge commit that names the key brings in its whole branch, so its files count too.
        const hitCommits = commits.filter((c) => mentions.test(c.message));
        const changeCommits = hitCommits;
        const hitPrs = prs.filter((p) => mentions.test(p.title) || mentions.test(p.headRefName) || mentions.test(p.body || ""));
        const hitBranches = branches.filter((b) => mentions.test(b));
        const files = new Map();
        for (const c of changeCommits.slice(0, 20)) for (const f of await this.#files(repo, c.sha)) if (!files.has(f.filename) || files.get(f.filename).via) files.set(f.filename, { ...f, ...via(which(c.message)) });
        for (const p of hitPrs.filter((p) => p.state === "OPEN").slice(0, 5))
          for (const f of await this.#prFiles(repo, p.number)) files.set(f.filename, { ...f, viaPr: p.number });
        if (hitCommits.length || hitPrs.length || hitBranches.length) {
          results.push({
            repo,
            commits: hitCommits.map((c) => ({ sha: c.sha.slice(0, 7), message: c.message.split("\n")[0], date: c.date, author: c.author, url: c.url, merge: /^Merge /.test(c.message), ...via(which(c.message)) })),
            prs: hitPrs.map(({ body, ...p }) => ({ ...p, ...via(which(p.title, p.headRefName, body)) })),
            branches: hitBranches,
            files: [...files.values()],
          });
        }
      } catch (e) {
        results.push({ repo, error: e.stderr?.toString().trim() || e.message });
      }
    }
    return { key, found: results.some((r) => !r.error), repos: results };
  }

  /**
   * Latest successful deployment per environment, plus the ones before it (newest first, up to HISTORY):
   * { env: { sha, ref, createdAt, url, history: [{ sha, createdAt, url }] } }. History is what Releases groups tickets by.
   */
  async deployments(repo, opts = this.deploys) {
    if (!REPO.test(repo)) throw new Error("Bad repo");
    if (opts?.source === "tags") return this.#tagDeploys(repo, opts.tags || {});
    const HISTORY = 10;
    return this.#cached(`deploys:${repo}`, async () => {
      const list = JSON.parse(await this.#gh(["api", `repos/${repo}/deployments?per_page=100`]));
      const out = {}, latestSeen = new Set(), hist = {};
      for (const d of list) { // newest first
        const env = d.environment;
        if (latestSeen.has(env) && (hist[env] || []).length >= HISTORY) continue;
        const statuses = JSON.parse(await this.#gh(["api", `repos/${repo}/deployments/${d.id}/statuses?per_page=5`]));
        const st = statuses[0];
        if (!latestSeen.has(env)) {
          latestSeen.add(env);
          // The newest deployment decides what's there now (inactive = retired, so nothing known is live).
          if (st?.state === "success") out[env] = { sha: d.sha, ref: d.ref, createdAt: st.created_at || d.created_at, url: st.environment_url || null };
        }
        // A deployment that succeeded and was later replaced reads "inactive": it still shipped.
        if (st?.state === "success" || st?.state === "inactive") (hist[env] ||= []).push({ sha: d.sha, createdAt: d.created_at, url: st.environment_url || null });
      }
      for (const env of Object.keys(out)) out[env].history = hist[env] || [];
      return out;
    });
  }

  // QAD-39: release tags as deploys (newest 100 tags, by commit date). Annotated tags point at a Tag, then the commit.
  async #tagDeploys(repo, patterns) {
    const [owner, name] = repo.split("/");
    return this.#cached(`tags:${repo}:${JSON.stringify(patterns)}`, async () => {
      const q = `query($o:String!,$n:String!){repository(owner:$o,name:$n){refs(refPrefix:"refs/tags/",first:100,orderBy:{field:TAG_COMMIT_DATE,direction:DESC}){nodes{name target{__typename ... on Commit{oid committedDate} ... on Tag{target{... on Commit{oid committedDate}}}}}}}}`;
      const r = JSON.parse(await this.#gh(["api", "graphql", "-f", `query=${q}`, "-F", `o=${owner}`, "-F", `n=${name}`]));
      const tags = (r.data?.repository?.refs?.nodes || []).map((t) => { const c = t.target?.oid ? t.target : t.target?.target || {}; return { name: t.name, sha: c.oid, date: c.committedDate }; });
      return deploysFromTags(tags, patterns);
    });
  }

  /** Is `ref` (a commit or branch) included in `sha`? */
  async includes(repo, ref, sha) {
    if (!REPO.test(repo) || !/^[\w./-]{1,200}$/.test(ref) || !/^[0-9a-f]{7,40}$/.test(sha)) throw new Error("Bad compare");
    return this.#cached(`inc:${repo}:${ref}:${sha}`, async () => {
      const r = JSON.parse(await this.#gh(["api", `repos/${repo}/compare/${encodeURIComponent(ref)}...${sha}`, "--jq", "{status: .status}"]));
      return r.status === "ahead" || r.status === "identical";
    });
  }

  /** Raw file content at a ref, for mismatch and flag checks. */
  async readFile(repo, filePath, ref = "HEAD") {
    if (!REPO.test(repo) || filePath.includes("..")) throw new Error("Bad repo or path");
    return this.#cached(`file:${repo}:${ref}:${filePath}`, () =>
      this.#gh(["api", `repos/${repo}/contents/${filePath}?ref=${encodeURIComponent(ref)}`, "-H", "Accept: application/vnd.github.raw"]),
    );
  }
}
