// QAD-18: which feature flags matter for a ticket, and do they differ between environments?
// A flag matters if the ticket text mentions it or the ticket's code uses it. Shared by the page and the server.
import type { FlagAnalysis, FlagExposure, FlagFeature, FlagPayload, FlagRow, FlagState, FlagUse, RelevantFlag, Ticket } from "./types.ts";
import type { SourceFileLike } from "./mismatches.ts";

/** A flag row from flagTable()/analyzeFlags(), or an older one with only `values`. */
export type FlagLike = { values?: Record<string, unknown> | null; exposure?: Record<string, FlagExposure> | null };

const FLAG_CODE_EXT = /\.(m?[jt]sx?|html|vue|svelte|py|rb|go|java|kt|swift)$/i;

// Flag keys referenced in source code: isOn("x"), isOff("x"), getFeatureValue("x", …), useFeature("x"), feature("x").
export function flagKeysInCode(source: string): string[] {
  const keys = new Set<string>();
  for (const m of source.matchAll(/\b(?:isOn|isOff|getFeatureValue|useFeature|useFeatureIsOn|feature|evalFeature)\(\s*["'`]([\w.:-]+)["'`]/g)) keys.add(m[1]!);
  return [...keys];
}

// Flag keys a ticket's text mentions as `backticked` words that are known flags.
export function flagKeysInText(text: string, knownKeys: string[]): string[] {
  const keys = new Set<string>();
  for (const m of text.matchAll(/`([\w.:-]+)`/g)) if (knownKeys.includes(m[1]!)) keys.add(m[1]!);
  return [...keys];
}

// What a condition object targets, in words: { role: "staff" } -> "role is staff". Unknown shapes -> null.
function conditionText(cond: unknown): string | null {
  if (!cond || typeof cond !== "object") return null;
  const parts: string[] = [];
  for (const [attr, test] of Object.entries(cond)) {
    if (attr.startsWith("$")) return null;
    if (test === null || typeof test !== "object") { parts.push(`${attr} is ${test}`); continue; }
    const [op, v, ...more]: unknown[] = Object.entries(test).flat();
    if (more.length) return null;
    if (op === "$eq") parts.push(`${attr} is ${v}`);
    else if (op === "$ne") parts.push(`${attr} is not ${v}`);
    else if (op === "$in" && Array.isArray(v)) parts.push(`${attr} is ${v.join(" or ")}`);
    else if (op === "$nin" && Array.isArray(v)) parts.push(`${attr} is not ${v.join(" or ")}`);
    else if (op === "$regex") parts.push(`${attr} matches ${v}`);
    else if (op === "$exists") parts.push(v ? `${attr} is set` : `${attr} is not set`);
    else return null;
  }
  return parts.join(" and ") || null;
}

const whom = (who: string | null) => (who === "?" ? "some users (a targeting rule)" : who ? `users where ${who}` : "users");
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const shown = (v: unknown) => (v === true ? "On" : v === false ? "Off" : JSON.stringify(v));

/**
 * What users get from one flag in one environment, from its GrowthBook SDK feature
 * ({ defaultValue, rules: [{ condition, force, coverage, variations, weights }] }).
 * state: "on" | "off" | "partial" (some users get another value) | "value" (a non-boolean everyone gets) | "missing".
 * text: plain words for a tester, e.g. "On for 10% of users", "On where role is staff".
 */
export function flagExposure(feature: FlagFeature | null | undefined): FlagExposure {
  if (!feature) return { state: "missing", text: "Not set up" };
  const dflt = feature.defaultValue;
  const groups: string[] = [];
  let everyone = dflt;
  for (const r of feature.rules || []) {
    if (r.enabled === false) continue;
    const who = r.condition ? conditionText(r.condition) || "?" : null; // "?": a rule too complex to put in words
    const cover = typeof r.coverage === "number" && r.coverage < 1 ? r.coverage : null;
    if (Array.isArray(r.variations)) {
      const share = (cover ?? 1);
      groups.push(`in an experiment for ${pct(share)} of ${whom(who)}`);
      if (!who && cover === null) break;
      continue;
    }
    if (!("force" in r)) continue;
    if (!who && cover === null) { everyone = r.force; break; } // applies to everyone: later rules never run
    if (JSON.stringify(r.force) === JSON.stringify(everyone)) continue;
    const verb = r.force === true ? "On" : r.force === false ? "Off" : shown(r.force);
    groups.push(`${verb} for ${who === "?" ? `${cover !== null ? `${pct(cover)} of ` : ""}some users (a targeting rule)` : cover !== null ? `${pct(cover)} of ${whom(who)}` : whom(who)}`);
  }
  if (!groups.length) return typeof everyone === "boolean" ? { state: everyone ? "on" : "off", text: shown(everyone) } : { state: "value", text: shown(everyone) };
  const rest = typeof everyone === "boolean" ? `${shown(everyone).toLowerCase()} for everyone else` : `${shown(everyone)} for everyone else`;
  const text = groups.length === 1 ? `${groups[0]}, ${rest}` : `${groups.length} rules: ${groups.join("; ")}; ${rest}`;
  return { state: "partial", text: text[0].toUpperCase() + text.slice(1) };
}

/**
 * All flags with their value in each environment, from GrowthBook SDK payloads
 * ({ features: { key: { defaultValue, rules } } }), one per environment. A missing payload counts as empty.
 * `values` is the default value (what a user no rule picks out gets); `exposure` says who gets what.
 */
export function flagTable(payloads: Record<string, FlagPayload | null | undefined>): FlagRow[] {
  const envs = Object.keys(payloads);
  const feats: Record<string, Record<string, FlagFeature>> = Object.fromEntries(envs.map((e) => [e, payloads[e]?.features || {}]));
  const keys = [...new Set(envs.flatMap((e) => Object.keys(feats[e]!)))].sort();
  return keys.map((key) => {
    const values = Object.fromEntries(envs.map((e) => [e, key in feats[e]! ? feats[e]![key]!.defaultValue : null]));
    const exposure = Object.fromEntries(envs.map((e) => [e, flagExposure(feats[e]![key])]));
    return { key, values, exposure, differs: new Set(Object.values(exposure).map((x) => x.text)).size > 1 };
  });
}

/** One flag in one environment, in words, from a flagTable()/analyzeFlags() row. Older rows have no `exposure`. */
export function flagText(f: FlagLike | null | undefined, env: string): string {
  const x = f?.exposure?.[env];
  if (x) return x.text;
  const v = f?.values?.[env];
  return v === true ? "On" : v === false ? "Off" : v === undefined || v === null ? "Unknown" : JSON.stringify(v);
}

/** "on" | "off" | "partial" | "value" | "missing" | "unknown". */
export function flagState(f: FlagLike | null | undefined, env: string): FlagState | "unknown" {
  const x = f?.exposure?.[env];
  if (x) return x.state;
  const v = f?.values?.[env];
  return v === true ? "on" : v === false ? "off" : v === undefined || v === null ? "unknown" : "value";
}

/**
 * @param ticket        a Ticket
 * @param allFlags      flagTable() output
 * @param environments  environment names, in display order
 * @param files         [{ repo, filename, ref, source }] the ticket's changed files, already read
 */
export function analyzeFlags(ticket: Pick<Ticket, "description" | "comments">, allFlags: FlagRow[], environments: string[], files: SourceFileLike[], codeError: string | null = null): FlagAnalysis {
  const known = allFlags.map((f) => f.key);
  const text = [ticket.description, ...ticket.comments.map((c) => c.body)].join("\n");
  const mentioned = new Set(flagKeysInText(text, known));
  const usedIn = new Map<string, FlagUse[]>();
  for (const f of files.filter((f) => FLAG_CODE_EXT.test(f.filename))) {
    for (const key of flagKeysInCode(f.source)) {
      if (!usedIn.has(key)) usedIn.set(key, []);
      usedIn.get(key)!.push({ repo: f.repo!, file: f.filename, ref: f.ref! });
    }
  }
  const relevant = [...new Set([...mentioned, ...usedIn.keys()])].sort().map((key): RelevantFlag => {
    const f = allFlags.find((x) => x.key === key);
    return { key, values: f?.values || null, exposure: f?.exposure || null, differs: Boolean(f?.differs), unknown: !f, mentionedInTicket: mentioned.has(key), usedIn: usedIn.get(key) || [] };
  });
  return { environments, relevant, differences: relevant.filter((f) => f.differs || f.unknown), allFlags, codeError };
}
