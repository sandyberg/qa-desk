// QAD-70: Releases, from the code. A ticket is released when a deploy to production first carries its code; flags
// decide when users get it. Jira fix versions are optional. Shared by the page and any other host.
import type { DeployState, ReleasedIn } from "./types.ts";

/** One ticket, as Releases sees it. States are deployStatus states; undefined = unknown. */
export interface ReleaseItem {
  key: string;
  summary?: string;
  status?: string;
  done?: boolean;
  inDev?: boolean;
  passed?: boolean;
  /** Failures not recorded in Jira yet */
  failures?: number;
  notRun?: number;
  total?: number;
  qa?: DeployState;
  prod?: DeployState;
  released?: ReleasedIn | null;
  /** Flags the ticket names */
  flags?: { key: string; qa?: { state: string; text: string }; prod?: { state: string; text: string } }[];
  /** ids from attentionFor */
  attention?: string[];
  /** Fix version names */
  fixVersions?: string[];
}

export interface ReleaseGroup {
  deploy: ReleasedIn | null;
  items: ReleaseItem[];
  versions: string[];
  suggest: string | null;
}

export interface ReleaseFlag {
  key: string;
  prodText: string;
  tickets: string[];
  verdict: "on" | "ready" | "not-yet";
  why: string;
}

export interface Releases {
  next: { items: (ReleaseItem & { qaLine: { cls: string; text: string } })[]; ready: boolean; blockers: string[]; turnOn: { key: string; prodText: string; tickets: string[] }[] };
  waitingFlag: ReleaseItem[];
  noFixVersion: (ReleaseItem & { deploy: ReleasedIn | null; suggest: string | null })[];
  released: ReleaseGroup[];
  flags: ReleaseFlag[];
}

/**
 * @param items [{ key, summary, status, done, inDev, passed, failures (unrecorded), notRun, total,
 *                 qa: state, prod: state, released: { sha, createdAt, url, repo } | null,
 *                 flags: [{ key, qa: { state, text }, prod: { state, text } }]  (flags the ticket names),
 *                 attention: [ids from attentionFor], fixVersions: [names] }]
 *   states are deployStatus states: "on" | "partly" | "off" | "none" | undefined (unknown)
 * @param o { qa: "UAT", prod: "Prod", since: ISO date (released deploys older than this are left out),
 *            fixVersions: false  (QAD-71: the team keeps Jira fix versions; name releases by them and list gaps) }
 */
export function releases(items: ReleaseItem[], { qa = "test", prod = "production", since = null, fixVersions = false }: { qa?: string; prod?: string; since?: string | null; fixVersions?: boolean } = {}): Releases {
  // Next release: the code is where QA tests, but not (all) in production yet.
  const next = items.filter((t) => (t.qa === "on" || t.qa === "partly") && t.prod !== "on").map((t) => ({ ...t, qaLine: qaLine(t) }));
  const blockers: string[] = [];
  const dev = next.filter((t) => t.inDev).length, untested = next.filter((t) => !t.inDev && !t.passed).length, fails = next.reduce((n, t) => n + (t.failures || 0), 0);
  if (dev) blockers.push(`${dev} ${dev === 1 ? "ticket is" : "tickets are"} still in development`);
  if (untested) blockers.push(`${untested} ${untested === 1 ? "ticket hasn't" : "tickets haven't"} passed QA`);
  if (fails) blockers.push(`${fails} ${fails === 1 ? "failure" : "failures"} to record`);
  const turnOn = new Map<string, { key: string; prodText: string; tickets: string[] }>();
  for (const t of next) for (const f of t.flags || []) if (f.prod?.state !== "on" && (f.qa?.state === "on" || f.qa?.state === "partial")) {
    if (!turnOn.has(f.key)) turnOn.set(f.key, { key: f.key, prodText: f.prod?.text || "Unknown", tickets: [] });
    turnOn.get(f.key)!.tickets.push(t.key);
  }

  // Released: grouped by the deploy that first carried each ticket, newest first.
  const shipped = items.filter((t) => t.prod === "on");
  const groups = new Map<string, ReleaseGroup>();
  for (const t of shipped) {
    const r = t.released, id = r ? `${r.repo}@${r.sha}` : "earlier";
    if (r && since && String(r.createdAt) < since) continue;
    if (!groups.has(id)) groups.set(id, { deploy: r || null, items: [], versions: [], suggest: null });
    groups.get(id)!.items.push(t);
  }
  // With fix versions: each deploy also carries the versions its tickets name, and a deploy whose tickets name exactly
  // one version suggests it for the ones that name none.
  for (const g of groups.values()) {
    const names = [...new Set(g.items.flatMap((t) => t.fixVersions || []))].sort();
    g.versions = fixVersions ? names : [];
    g.suggest = fixVersions && names.length === 1 ? names[0]! : null;
  }
  const released = [...groups.values()].sort((a, b) => (!a.deploy ? 1 : !b.deploy ? -1 : String(b.deploy.createdAt).localeCompare(String(a.deploy.createdAt))));

  // Can each flag go on in production? Only when every ticket behind it has passed QA and its code is there.
  const byFlag = new Map<string, { key: string; prod: { state: string; text: string }; tickets: ReleaseItem[] }>();
  for (const t of items) for (const f of t.flags || []) {
    if (!byFlag.has(f.key)) byFlag.set(f.key, { key: f.key, prod: f.prod || { state: "unknown", text: "Unknown" }, tickets: [] });
    byFlag.get(f.key)!.tickets.push(t);
  }
  const flags = [...byFlag.values()].sort((a, b) => a.key.localeCompare(b.key)).map((f): ReleaseFlag => {
    const notPassed = f.tickets.filter((t) => !t.passed).map((t) => t.key);
    const notShipped = f.tickets.filter((t) => t.prod !== "on").map((t) => t.key);
    const on = f.prod.state === "on";
    const verdict = on ? "on" : !notPassed.length && !notShipped.length ? "ready" : "not-yet";
    const why: string[] = [], many = (a: string[]) => a.length > 1;
    if (notShipped.length && notShipped.join() === notPassed.join()) why.push(`${list(notPassed)} ${many(notPassed) ? "haven't" : "hasn't"} passed QA and ${many(notPassed) ? "aren't" : "isn't"} in ${prod} yet`);
    else {
      if (notShipped.length) why.push(`${list(notShipped)} ${many(notShipped) ? "aren't" : "isn't"} in ${prod} yet`);
      if (notPassed.length) why.push(`${list(notPassed)} ${many(notPassed) ? "haven't" : "hasn't"} passed QA`);
    }
    return { key: f.key, prodText: f.prod.text, tickets: f.tickets.map((t) => t.key), verdict, why: on ? (why.length ? `It's already on for everyone, though ${why.join(" and ")}.` : "") : why.length ? `${why.join(", and ")}.`.replace(/^./, (c) => c.toUpperCase()) : `Every ticket behind it passed QA and is in ${prod}.` };
  });

  return {
    next: { items: next, ready: next.length > 0 && !blockers.length, blockers, turnOn: [...turnOn.values()] },
    waitingFlag: items.filter((t) => (t.attention || []).includes("waiting-flag")),
    // Shipped tickets with no fix version, each with the version its deploy suggests (or null).
    noFixVersion: fixVersions ? released.flatMap((g) => g.items.filter((t) => !(t.fixVersions || []).length).map((t) => ({ ...t, deploy: g.deploy, suggest: g.suggest }))) : [],
    released,
    flags,
  };
}

function qaLine(t: ReleaseItem): { cls: "good" | "warn" | "bad"; text: string } {
  if (t.inDev) return { cls: "bad", text: `Still in development (${t.status})` };
  if (t.passed) return { cls: "good", text: "Passed by QA" };
  if (t.failures) return { cls: "bad", text: `${t.failures} ${t.failures === 1 ? "failure" : "failures"} to record` };
  if (t.done) return { cls: "warn", text: "Closed without a QA pass" };
  if (!t.total) return { cls: "warn", text: "In QA, no test cases yet" };
  return { cls: "warn", text: `In QA: ${t.total - t.notRun!} of ${t.total} cases run` };
}

const list = (a: string[]): string => (a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a.at(-1) : a[0] || "");
