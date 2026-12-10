// QAD-40: a release-day smoke checklist for the next release. Picks a few cases per ticket to run in production right
// after the deploy, and the cases to run once each flag is turned on there. No Claude needed: the cases already exist.
import type { TestCase } from "./types.ts";

export type SmokeCase = Pick<TestCase, "id" | "title"> & Partial<Pick<TestCase, "covers" | "automation" | "account" | "flags" | "kind" | "steps">>;

export interface SmokeTicket {
  key: string;
  summary?: string;
  cases?: SmokeCase[];
  /** Flags the ticket names, with their state in production */
  flags?: { key: string; prod?: string }[];
}

export interface SmokeItem {
  key: string;
  caseId: string;
  title: string;
  account: string;
  auto: boolean;
  why: string;
}

export interface SmokeFlag {
  key: string;
  prodState: string | undefined;
  items: SmokeItem[];
}

export interface SmokeChecklist {
  afterDeploy: SmokeItem[];
  flags: SmokeFlag[];
  uncovered: string[];
}

/**
 * @param tickets [{ key, summary, cases: [{ id, title, covers[], automation, account, flags: { key: bool } }],
 *                   flags: [{ key, prod: state }] }]   flags the ticket names, with their state in production
 * @param o { perTicket: 2 }
 * @returns { afterDeploy: [item], flags: [{ key, prodState, items: [item] }], uncovered: [key] }
 *   item: { key, caseId, title, account, auto, why }
 */
export function smokeChecklist(tickets: SmokeTicket[], { perTicket = 2 }: { perTicket?: number } = {}): SmokeChecklist {
  const afterDeploy: SmokeItem[] = [], byFlag = new Map<string, SmokeFlag>(), uncovered: string[] = [];
  for (const t of tickets) {
    const cases = (t.cases || []).filter((c) => c.kind !== "cli"); // a command on the tester's computer doesn't test production
    if (!cases.length) { uncovered.push(t.key); continue; }
    const pending = new Map((t.flags || []).filter((f) => f.prod !== "on").map((f) => [f.key, f]));
    const flagCase = (c: SmokeCase) => Object.keys(c.flags || {}).find((k) => pending.has(k));
    // Cases that need a flag that isn't on in production yet wait for it; a case that checks the flag's current
    // (off) state proves the feature stays hidden after the deploy.
    const hidden = cases.filter((c) => { const k = flagCase(c); return k && c.flags![k] === false && pending.get(k)!.prod === "off"; });
    const waiting = cases.filter((c) => { const k = flagCase(c); return k && c.flags![k] === true; });
    const free = cases.filter((c) => !flagCase(c));
    const picked = pick(free, perTicket);
    for (const c of picked) afterDeploy.push(item(t, c, picked.length > 1 || cases.length > 1 ? `covers ${critText(c)}` : "the ticket's only case"));
    for (const c of hidden.slice(0, 1)) afterDeploy.push(item(t, c, `${flagCase(c)} is off in production: users mustn't see the change yet`));
    for (const f of pending.values()) {
      const mine = pick(waiting.filter((c) => c.flags![f.key] === true), perTicket);
      const run = mine;
      if (!byFlag.has(f.key)) byFlag.set(f.key, { key: f.key, prodState: f.prod, items: [] });
      for (const c of run) byFlag.get(f.key)!.items.push(item(t, c, `needs ${f.key} on`));
      // No case needs the flag on: re-run the after-deploy picks once it's on, since that's when users get them.
      if (!run.length) for (const c of picked) byFlag.get(f.key)!.items.push(item(t, c, `again, now that users get it`));
    }
    if (!picked.length && !hidden.length && !waiting.length) uncovered.push(t.key);
  }
  return { afterDeploy, flags: [...byFlag.values()], uncovered };
}

// Greedy: the case covering the most criteria not yet covered; ties go to Auto QA, then to fewer steps.
function pick(cases: SmokeCase[], n: number): SmokeCase[] {
  const out: SmokeCase[] = [], seen = new Set<number>();
  const pool = [...cases];
  while (out.length < n && pool.length) {
    const score = (c: SmokeCase) => (c.covers || []).filter((x) => !seen.has(x)).length;
    pool.sort((a, b) => score(b) - score(a) || Number(b.automation === "auto-qa") - Number(a.automation === "auto-qa") || (a.steps?.length || 0) - (b.steps?.length || 0));
    const c = pool.shift()!;
    if (out.length && !score(c)) break; // nothing new to cover
    out.push(c);
    for (const x of c.covers || []) seen.add(x);
  }
  return out;
}

const critText = (c: SmokeCase) => ((c.covers || []).length ? `criteri${c.covers!.length > 1 ? "a" : "on"} ${c.covers!.join(", ")}` : "the main path");
const item = (t: SmokeTicket, c: SmokeCase, why: string): SmokeItem => ({ key: t.key, caseId: c.id, title: c.title, account: c.account || "", auto: c.automation === "auto-qa", why });

/** The checklist as plain text, to paste into a release thread or ticket. */
export function smokeText(list: SmokeChecklist, { release = "the release", prod = "production", caseName = (id: string) => id }: { release?: string; prod?: string; caseName?: (id: string) => string } = {}): string {
  const all = [...list.afterDeploy, ...list.flags.flatMap((f) => f.items)], accts = [...new Set(all.map((i) => i.account))];
  const one = accts.length === 1 && accts[0] ? accts[0] : null; // say a shared account once
  const line = (i: SmokeItem) => `[ ] ${i.key} ${caseName(i.caseId)}: ${i.title}${i.account && !one ? ` (account: ${i.account})` : ""}`;
  const out = [`Smoke checklist for ${release}`, ...(one ? [`Account for every case: ${one}`] : []), "", `Right after the deploy to ${prod}:`, ...list.afterDeploy.map(line)];
  for (const f of list.flags) out.push("", `After turning on ${f.key} in ${prod}:`, ...(f.items.length ? f.items.map(line) : ["[ ] (no case needs it; check the feature by hand)"]));
  if (list.uncovered.length) out.push("", `No cases yet: ${list.uncovered.join(", ")}. Check these by hand.`);
  return out.join("\n");
}
