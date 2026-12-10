// QAD-68: "Needs attention": where a ticket's Jira status, its code and its flags tell different stories.
// Each rule is a question a tester or lead would ask, answered per ticket with one sentence saying why.
// Shared by the page and any other host; no team-specific values (production is whatever env the config names).
import type { DeployState } from "./types.ts";

/** A flag the ticket names, as it is in production. */
export interface AttentionFlag {
  key: string;
  state: string;
  text: string;
}

export interface AttentionInput {
  done?: boolean;
  passed?: boolean;
  /** The production env's deployStatus entry */
  deploy?: { state?: DeployState } | null;
  inQa?: boolean;
  qaSince?: string | null;
  now?: string;
  waitDays?: number;
  flags?: AttentionFlag[];
}

export interface Attention {
  id: AttentionId;
  label: string;
  why: string;
}

export type AttentionId = "live-untested" | "shipped-untested" | "closed-not-shipped" | "jira-behind" | "waiting-qa" | "waiting-flag";

export const ATTENTION: { id: AttentionId; label: string; hint: string }[] = [
  { id: "live-untested", label: "Users can see it, not passed yet", hint: "Its code is in production and a flag it names is on there, but QA hasn't passed it." },
  { id: "shipped-untested", label: "Shipped before QA passed it", hint: "Its code is in production, but QA hasn't passed it and it isn't closed." },
  { id: "closed-not-shipped", label: "Closed, but not in production", hint: "Closed in Jira, but its code isn't in production, or only part of it is." },
  { id: "jira-behind", label: "Shipped, Jira not updated", hint: "QA passed it and its code is in production, but it isn't closed in Jira." },
  { id: "waiting-qa", label: "Waiting in QA over {days} days", hint: "It has been in QA longer than {days} days, and QA hasn't passed it." },
  { id: "waiting-flag", label: "Waiting on a flag", hint: "Its code is in production, but a flag it names is off there, so users don't have it yet." },
];

/**
 * @param t  { done: bool, passed: bool, deploy: { state } | null  (the production env's deployStatus entry),
 *             inQa: bool, qaSince: ISO | null, now: ISO, waitDays: number (default 3),
 *             flags: [{ key, state, text }]  (flags the ticket names, as they are in production) }
 * @param o  { prod: "Prod" }  the production environment's label, for the sentences
 * @returns  [{ id, label, why }] in ATTENTION order
 */
export function attentionFor(t: AttentionInput, { prod = "production", fmt = (iso: string) => String(iso).slice(0, 10) }: { prod?: string; fmt?: (iso: string) => string } = {}): Attention[] {
  const out: Attention[] = [];
  const add = (id: AttentionId, why: string) => out.push({ id, label: ATTENTION.find((a) => a.id === id)!.label.replace("{days}", String(t.waitDays ?? 3)), why });
  // Waiting in QA needs only Jira, so it's checked even when deploys are unknown.
  const waitDays = t.waitDays ?? 3, days = t.inQa && t.qaSince ? Math.floor((Date.parse(t.now || new Date().toISOString()) - Date.parse(t.qaSince)) / 864e5) : null;
  const waiting = days !== null && days >= waitDays && !t.passed ? `It has been in QA for ${days} days (since ${fmt(t.qaSince!)}), and QA hasn't passed it.` : null;
  const st = t.deploy?.state;
  if (!st) { if (waiting) add("waiting-qa", waiting); return out; } // deploys unknown: say nothing else rather than guess
  const hasCode = st !== "none", inProd = st === "on" || st === "partly";
  const some = st === "partly" ? "Some of its code" : "Its code";
  const live = (t.flags || []).filter((f) => f.state === "on" || f.state === "partial");
  const dark = (t.flags || []).filter((f) => f.state === "off");
  // "promo is on for 10% of users": who gets it, without the "off for everyone else" tail.
  const flagWords = (fs: AttentionFlag[]) => fs.map((f) => `${f.key} is ${f.text.split(", ")[0].replace(/^./, (c) => c.toLowerCase())}`).join(" and ");
  if (inProd && !t.passed && live.length) add("live-untested", `${some} is in ${prod}, where ${flagWords(live)}, but QA hasn't passed it.`);
  if (inProd && !t.passed && !t.done) add("shipped-untested", `${some} is in ${prod}, but QA hasn't passed it.${dark.length && !live.length ? ` ${dark.map((f) => f.key).join(", ")} ${dark.length > 1 ? "are" : "is"} off there, so users don't see it yet.` : ""}`);
  if (t.done && hasCode && st !== "on") add("closed-not-shipped", st === "partly" ? `It's closed, but only some of its code is in ${prod}.` : `It's closed, but its code isn't in ${prod}.`);
  if (t.passed && st === "on" && !t.done) add("jira-behind", `QA passed it and its code is in ${prod}, but it isn't closed in Jira.`);
  if (waiting) add("waiting-qa", waiting);
  if (st === "on" && dark.length) add("waiting-flag", `Its code is in ${prod}, but ${dark.map((f) => f.key).join(", ")} ${dark.length > 1 ? "are" : "is"} off there, so users don't have it yet.`);
  return out;
}
