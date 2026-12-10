// Release readiness, now and on any past release day. A ticket's readiness at a moment comes from what QA Desk already
// has: its Jira status at that moment (the changelog, ticket.statusHistory) and the test runs that had finished by then.
// Nothing new is stored. Shared by the page and any other host; no Node or browser APIs.
import type { ReleasedIn, StatusChange } from "./types.ts";

/** Where a ticket stands for a release, best first. */
export type ReadinessState = "passed" | "testing" | "failing" | "dev" | "untested";

export const READINESS: { id: ReadinessState; label: string; hint: string }[] = [
  { id: "passed", label: "Passed QA", hint: "Every test case passed." },
  { id: "testing", label: "In QA", hint: "In a QA status, with cases still to pass." },
  { id: "dev", label: "In development", hint: "Not handed to QA yet." },
  { id: "failing", label: "Failing", hint: "A case's latest result is a fail or blocked." },
  { id: "untested", label: "Closed without a QA pass", hint: "Closed or moved on in Jira before every case passed." },
];

/** A run as readiness needs it. Only runs a person stands behind count (by hand, guided, or an approved Auto QA verdict). */
export interface RunAt {
  caseId: string;
  status: "pass" | "fail" | "blocked";
  finishedAt: string;
}

export interface TicketHistory {
  key: string;
  summary: string;
  /** Jira status now */
  status: string;
  statusCategory: "todo" | "inprogress" | "done";
  statusHistory?: StatusChange[];
  /** The ticket's test cases (ids) */
  caseIds: string[];
  /** Runs that count, any order */
  runs: RunAt[];
}

export interface ReadinessOptions {
  /** Jira statuses that mean "in QA" (config qa.statuses) */
  qaStatuses?: string[];
  /** Statuses that mean QA is over (config qa.passTo); "Done"-like names count too */
  doneStatuses?: string[];
}

export interface TicketReadiness {
  state: ReadinessState;
  /** Jira status at that moment */
  status: string;
  total: number;
  pass: number;
  fail: number;
  notRun: number;
}

const DONE_WORDS = /^(done|closed|resolved|released|shipped|complete(d)?)$/i;
const lower = (a: string[] = []) => a.map((s) => s.toLowerCase());

/** The ticket's Jira status at `at` (ISO), from its changelog. null `at` = now. */
export function statusAt(t: Pick<TicketHistory, "status" | "statusHistory">, at: string | null): string {
  const h = [...(t.statusHistory || [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (at === null || !h.length) return t.status;
  const when = Date.parse(at);
  const before = h.filter((x) => Date.parse(x.at) <= when);
  if (before.length) return before[before.length - 1]!.to;
  return h[0]!.from || t.status; // before its first change: the status it started in
}

/** Each case's latest counting run that finished by `at` (null = now). */
export function caseStatsAt(caseIds: string[], runs: RunAt[], at: string | null) {
  const when = at === null ? Infinity : Date.parse(at);
  const latest = new Map<string, RunAt>();
  for (const r of runs) {
    if (!caseIds.includes(r.caseId) || !(Date.parse(r.finishedAt) <= when)) continue;
    const had = latest.get(r.caseId);
    if (!had || Date.parse(r.finishedAt) > Date.parse(had.finishedAt)) latest.set(r.caseId, r);
  }
  const last = caseIds.map((id) => latest.get(id)?.status);
  return { total: caseIds.length, pass: last.filter((s) => s === "pass").length, fail: last.filter((s) => s === "fail" || s === "blocked").length, notRun: last.filter((s) => !s).length };
}

/** Where the ticket stood at `at` (null = now). */
export function readinessAt(t: TicketHistory, at: string | null, o: ReadinessOptions = {}): TicketReadiness {
  const status = statusAt(t, at);
  const st = caseStatsAt(t.caseIds, t.runs, at);
  const qa = lower(o.qaStatuses || ["In QA"]), done = lower(o.doneStatuses);
  const s = status.toLowerCase();
  // Status categories exist only for the current status; a past status is "done" by name.
  const isDone = (at === null || status === t.status ? t.statusCategory === "done" : false) || done.includes(s) || DONE_WORDS.test(status);
  let state: ReadinessState;
  if (st.total > 0 && st.pass === st.total) state = "passed";
  else if (st.fail > 0 && !isDone) state = "failing";
  else if (qa.includes(s)) state = "testing";
  else if (isDone) state = "untested";
  else state = "dev";
  return { state, status, ...st };
}

export interface SnapshotTicket {
  key: string;
  summary: string;
  /** At the release (or now, for the next release) */
  then: TicketReadiness;
  now: TicketReadiness;
}

export interface ReleaseSnapshot {
  /** "next", or `${repo}@${sha}` for a deploy */
  id: string;
  /** Deploy time; null for the next release */
  at: string | null;
  deploy: ReleasedIn | null;
  versions: string[];
  tickets: SnapshotTicket[];
  /** Made-up history for the public demo: always labelled as such */
  sample?: boolean;
}

/** The runs that count for readiness: by hand, guided, or an Auto QA verdict a tester approved (never one waiting or rejected). */
export function runsThatCount(results: { caseId: string; status: RunAt["status"]; finishedAt: string; review?: { state: string } }[]): RunAt[] {
  return results.filter((r) => !r.review || r.review.state === "approved").map((r) => ({ caseId: r.caseId, status: r.status, finishedAt: r.finishedAt }));
}

/** The picker's order: the next release first, then every past one (real or sample), newest first. */
export function orderReleases(next: ReleaseSnapshot, past: ReleaseSnapshot[]): ReleaseSnapshot[] {
  return [next, ...[...past].sort((a, b) => String(b.at).localeCompare(String(a.at)))];
}

export type StateCounts = Record<ReadinessState, number>;

export function countStates(tickets: { then: TicketReadiness }[]): StateCounts {
  const out = Object.fromEntries(READINESS.map((r) => [r.id, 0])) as StateCounts;
  for (const t of tickets) out[t.then.state]++;
  return out;
}

/**
 * One release's readiness: each ticket as it stood at the release (`at`, null = the next release, judged now) and as it
 * stands now.
 */
export function snapshot(id: string, at: string | null, deploy: ReleasedIn | null, tickets: TicketHistory[], o: ReadinessOptions = {}, versions: string[] = []): ReleaseSnapshot {
  return {
    id, at, deploy, versions,
    tickets: tickets.map((t) => ({ key: t.key, summary: t.summary, then: readinessAt(t, at, o), now: readinessAt(t, null, o) })),
  };
}

/** "Ready" means every ticket passed QA; the words say what holds it back. */
export function verdict(s: Pick<ReleaseSnapshot, "tickets">) {
  const c = countStates(s.tickets), n = s.tickets.length;
  const notPassed = n - c.passed;
  return { ready: n > 0 && notPassed === 0, total: n, passed: c.passed, share: n ? c.passed / n : 0, counts: c };
}
