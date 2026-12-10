// Code-location connector backed by the GitHub CLI (`gh`), using the user's own `gh auth`.
// For a ticket key, finds commits, PRs and branches that mention it, plus the files they touched.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ISSUE_KEY } from "../tracker/normalize.ts";
import { deploysFromTags } from "../../../web/core/deploys.ts";
import type { GitTag } from "../../../web/core/deploys.ts";
import type { ChangedFile, CodeCommit, CodeConnector, CodeLocation, CodePr, ConnectorStatus, DeploySource, DeployHistoryEntry, LocateOptions, RepoCode, RepoDeploys } from "../../../web/core/types.ts";

// What gh returns for the calls below (only the fields asked for).
interface GhCommit { sha: string; message: string; date: string; author: string; url: string }
type GhPr = Omit<CodePr, "via"> & { body?: string };
interface GhDeployment { id: number; environment: string; sha: string; ref: string; created_at: string }
interface GhDeploymentStatus { state: string; created_at?: string; environment_url?: string }
interface GhTagNode { name: string; target?: { oid?: string; committedDate?: string; target?: { oid?: string; committedDate?: string } } }

const run = promisify(execFile);
const REPO = /^[\w.-]+\/[\w.-]+$/;
const CACHE_MS = 60_000;

export class GithubGhCode implements CodeConnector {
  name: string;
  deploys: DeploySource;
  repos: string[];
  gh: string;
  cache: Map<string, { at: number; value: unknown }>;

  constructor({ repos = [], gh = "gh", deploys = {} }: { repos?: string[]; gh?: string; deploys?: DeploySource } = {}) {
    this.name = "github-gh";
    this.deploys = deploys; // { source: "deployments" (default) | "tags", tags: { env: "v*" } }
    this.repos = repos.filter((r) => REPO.test(r));
    this.gh = gh;
    this.cache = new Map();
  }

  async #gh(args: string[]): Promise<string> {
    const { stdout } = await run(this.gh, args, { maxBuffer: 20 * 1024 * 1024, timeout: 30_000 });
    return stdout;
  }

  async #cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as T;
    const value = await fn();
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }

  async status(): Promise<ConnectorStatus> {
    try {
      await this.#gh(["auth", "status"]);
      return { connector: this.name, connected: true, repos: this.repos };
    } catch (e) {
      return { connector: this.name, connected: false, error: "gh is not signed in (run `gh auth login`)", repos: this.repos };
    }
  }

  #commits(repo: string): Promise<GhCommit[]> {
    return this.#cached(`commits:${repo}`, async () => {
      const out = await this.#gh(["api", `repos/${repo}/commits?per_page=100`, "--paginate", "--jq", ".[] | {sha, message: .commit.message, date: .commit.author.date, author: .commit.author.name, url: .html_url}"]);
      return out.split("\n").filter(Boolean).map((l) => JSON.parse(l));
    });
  }

  #prs(repo: string): Promise<GhPr[]> {
    return this.#cached(`prs:${repo}`, async () => {
      const out = await this.#gh(["pr", "list", "-R", repo, "--state", "all", "--limit", "200", "--json", "number,title,headRefName,state,url,mergedAt,isDraft,body"]);
      return JSON.parse(out);
    });
  }

  #branches(repo: string): Promise<string[]> {
    return this.#cached(`branches:${repo}`, async () => {
      const out = await this.#gh(["api", `repos/${repo}/branches?per_page=100`, "--paginate", "--jq", ".[].name"]);
      return out.split("\n").filter(Boolean);
    });
  }

  #files(repo: string, sha: string): Promise<ChangedFile[]> {
    return this.#cached(`files:${repo}:${sha}`, async () => {
      const out = await this.#gh(["api", `repos/${repo}/commits/${sha}`, "--jq", ".files[] | {filename, status, additions, deletions}"]);
      return out.split("\n").filter(Boolean).map((l) => JSON.parse(l));
    });
  }

  #prFiles(repo: string, number: number): Promise<ChangedFile[]> {
    return this.#cached(`prfiles:${repo}:${number}`, async () => {
      const out = await this.#gh(["api", `repos/${repo}/pulls/${number}/files?per_page=100`, "--jq", ".[] | {filename, status, additions, deletions}"]);
      return out.split("\n").filter(Boolean).map((l) => JSON.parse(l));
    });
  }

  /** Where is the code for this ticket? */
  // `also`: linked tickets whose code counts as this ticket's (QAD-39); what they bring is marked `via` that key.
  async locate(key: string, { extraRepos = [], also = [] }: LocateOptions = {}): Promise<CodeLocation> {
    if (!ISSUE_KEY.test(key)) throw new Error(`Bad issue key: ${key}`);
    const keys = [key, ...also.filter((k) => ISSUE_KEY.test(k) && k !== key)].slice(0, 11);
    const res = keys.map((k): [string, RegExp] => [k, new RegExp(`(^|[^A-Z0-9])${k}(?![0-9])`, "i")]);
    const which = (...texts: (string | undefined)[]) => res.find(([, re]) => texts.some((t) => re.test(t || "")))?.[0];
    const mentions = { test: (t: string | undefined) => !!which(t) };
    const via = (k: string | undefined): { via?: string } => (k && k !== key ? { via: k } : {});
    const repos = [...new Set([...this.repos, ...extraRepos.filter((r) => REPO.test(r))])];
    const results: RepoCode[] = [];
    for (const repo of repos) {
      try {
        const [commits, prs, branches] = await Promise.all([this.#commits(repo), this.#prs(repo), this.#branches(repo)]);
        // A merge commit that names the key brings in its whole branch, so its files count too.
        const hitCommits = commits.filter((c) => mentions.test(c.message));
        const changeCommits = hitCommits;
        const hitPrs = prs.filter((p) => mentions.test(p.title) || mentions.test(p.headRefName) || mentions.test(p.body || ""));
        const hitBranches = branches.filter((b) => mentions.test(b));
        const files = new Map<string, ChangedFile>();
        for (const c of changeCommits.slice(0, 20)) for (const f of await this.#files(repo, c.sha)) if (!files.has(f.filename) || files.get(f.filename)!.via) files.set(f.filename, { ...f, ...via(which(c.message)) });
        for (const p of hitPrs.filter((p) => p.state === "OPEN").slice(0, 5))
          for (const f of await this.#prFiles(repo, p.number)) files.set(f.filename, { ...f, viaPr: p.number });
        if (hitCommits.length || hitPrs.length || hitBranches.length) {
          results.push({
            repo,
            commits: hitCommits.map((c): CodeCommit => ({ sha: c.sha.slice(0, 7), message: c.message.split("\n")[0], date: c.date, author: c.author, url: c.url, merge: /^Merge /.test(c.message), ...via(which(c.message)) })),
            prs: hitPrs.map(({ body, ...p }): CodePr => ({ ...p, ...via(which(p.title, p.headRefName, body)) })),
            branches: hitBranches,
            files: [...files.values()],
          });
        }
      } catch (e) {
        const err = e as Error & { stderr?: Buffer | string };
        results.push({ repo, error: err.stderr?.toString().trim() || err.message });
      }
    }
    return { key, found: results.some((r) => !r.error), repos: results };
  }

  /**
   * Latest successful deployment per environment, plus the ones before it (newest first, up to HISTORY):
   * { env: { sha, ref, createdAt, url, history: [{ sha, createdAt, url }] } }. History is what Releases groups tickets by.
   */
  async deployments(repo: string, opts: DeploySource | undefined = this.deploys): Promise<RepoDeploys> {
    if (!REPO.test(repo)) throw new Error("Bad repo");
    if (opts?.source === "tags") return this.#tagDeploys(repo, opts.tags || {});
    const HISTORY = 10;
    return this.#cached(`deploys:${repo}`, async () => {
      const list: GhDeployment[] = JSON.parse(await this.#gh(["api", `repos/${repo}/deployments?per_page=100`]));
      const out: RepoDeploys = {}, latestSeen = new Set<string>(), hist: Record<string, DeployHistoryEntry[]> = {};
      for (const d of list) { // newest first
        const env = d.environment;
        if (latestSeen.has(env) && (hist[env] || []).length >= HISTORY) continue;
        const statuses: GhDeploymentStatus[] = JSON.parse(await this.#gh(["api", `repos/${repo}/deployments/${d.id}/statuses?per_page=5`]));
        const st = statuses[0];
        if (!latestSeen.has(env)) {
          latestSeen.add(env);
          // The newest deployment decides what's there now (inactive = retired, so nothing known is live).
          if (st?.state === "success") out[env] = { sha: d.sha, ref: d.ref, createdAt: st.created_at || d.created_at, url: st.environment_url || null };
        }
        // A deployment that succeeded and was later replaced reads "inactive": it still shipped.
        if (st?.state === "success" || st?.state === "inactive") (hist[env] ||= []).push({ sha: d.sha, createdAt: d.created_at, url: st.environment_url || null });
      }
      for (const env of Object.keys(out)) out[env]!.history = hist[env] || [];
      return out;
    });
  }

  // QAD-39: release tags as deploys (newest 100 tags, by commit date). Annotated tags point at a Tag, then the commit.
  async #tagDeploys(repo: string, patterns: Record<string, string>): Promise<RepoDeploys> {
    const [owner, name] = repo.split("/");
    return this.#cached(`tags:${repo}:${JSON.stringify(patterns)}`, async () => {
      const q = `query($o:String!,$n:String!){repository(owner:$o,name:$n){refs(refPrefix:"refs/tags/",first:100,orderBy:{field:TAG_COMMIT_DATE,direction:DESC}){nodes{name target{__typename ... on Commit{oid committedDate} ... on Tag{target{... on Commit{oid committedDate}}}}}}}}`;
      const r = JSON.parse(await this.#gh(["api", "graphql", "-f", `query=${q}`, "-F", `o=${owner}`, "-F", `n=${name}`]));
      const tags = ((r.data?.repository?.refs?.nodes || []) as GhTagNode[]).map((t): GitTag => { const c = t.target?.oid ? t.target : t.target?.target || {}; return { name: t.name, sha: c.oid, date: c.committedDate }; });
      return deploysFromTags(tags, patterns);
    });
  }

  /** Is `ref` (a commit or branch) included in `sha`? */
  async includes(repo: string, ref: string, sha: string): Promise<boolean> {
    if (!REPO.test(repo) || !/^[\w./-]{1,200}$/.test(ref) || !/^[0-9a-f]{7,40}$/.test(sha)) throw new Error("Bad compare");
    return this.#cached(`inc:${repo}:${ref}:${sha}`, async () => {
      const r = JSON.parse(await this.#gh(["api", `repos/${repo}/compare/${encodeURIComponent(ref)}...${sha}`, "--jq", "{status: .status}"]));
      return r.status === "ahead" || r.status === "identical";
    });
  }

  /** Raw file content at a ref, for mismatch and flag checks. */
  async readFile(repo: string, filePath: string, ref = "HEAD"): Promise<string> {
    if (!REPO.test(repo) || filePath.includes("..")) throw new Error("Bad repo or path");
    return this.#cached(`file:${repo}:${ref}:${filePath}`, () =>
      this.#gh(["api", `repos/${repo}/contents/${filePath}?ref=${encodeURIComponent(ref)}`, "-H", "Accept: application/vnd.github.raw"]),
    );
  }
}
