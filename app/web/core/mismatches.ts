// QAD-17: Jira scope vs code. For each acceptance criterion, pull out the facts that can be
// checked in source (quoted UI text, $ amounts, `identifiers`) and look for them in the files
// the ticket changed. Deterministic and explainable. Shared by the page and the server: callers
// read the files (gh on the server, the helper in the artifact) and pass them in.
import type { AmountExplanation, CheckedFact, CriterionCheck, CriterionStatus, Fact, FactHit, FactStatus, FileToRead, MismatchAnalysis, Ticket, TicketComment } from "./types.ts";

/** A changed file as read: a SourceFile, though callers may leave out repo and ref. */
export type SourceFileLike = { filename: string; source: string; test?: boolean; repo?: string; ref?: string };
type CodeFile = SourceFileLike & { code: string };
export const CODE_EXT = /\.(m?[jt]sx?|html|vue|svelte|py|rb|go|java|kt|swift|json)$/i;
export const TEST_FILE = /(^|\/)(test|tests|__tests__|spec)\/|\.(test|spec)\.[a-z]+$/i;

export function extractFacts(criterion: string): Fact[] {
  const facts: Fact[] = [];
  for (const m of criterion.matchAll(/"([^"]{2,})"/g)) facts.push({ kind: "text", value: m[1]! });
  for (const m of criterion.matchAll(/`([^`]+)`/g)) facts.push({ kind: "ident", value: m[1]! });
  // $ amounts outside quotes (quoted text already covers its own amounts).
  const unquoted = criterion.replace(/"[^"]*"/g, " ").replace(/`[^`]*`/g, " ");
  for (const m of unquoted.matchAll(/\$\s?(\d+(?:\.\d{1,2})?)/g)) facts.push({ kind: "amount", value: m[1]! });
  return facts;
}

// Remove comments so "raised from 50 to 75" in a comment doesn't count as code.
export function stripComments(src: string, filename = ""): string {
  if (/\.html?$/i.test(filename)) src = src.replace(/<!--[\s\S]*?-->/g, " ");
  return src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1")
    .replace(/^\s*#[^\n]*/gm, " ");
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const words = (s: string) => norm(s).split(/[^a-z0-9']+/).filter((w) => w.length > 1);

function amountRegex(v: string): RegExp {
  const n = Number(v);
  const forms = new Set([v, String(n), n.toFixed(2)]);
  return new RegExp(`(^|[^\\d.])(${[...forms].map((f) => f.replace(".", "\\.")).join("|")})(?![\\d])`);
}

// Template literals like `Welcome back, ${name}!` as regexes, so UI text built at runtime matches.
export function templateMatchers(src: string): { re: RegExp; literal: string }[] {
  const out: { re: RegExp; literal: string }[] = [];
  for (const m of src.matchAll(/`((?:[^`\\]|\\.)*)`/g)) {
    const t = m[1]!;
    if (!t.includes("${")) continue;
    const parts = t.split(/\$\{[^}]*\}/);
    if (parts.join("").replace(/\W/g, "").length < 4) continue; // mostly placeholders: too loose
    const re = new RegExp("^" + parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".+?") + "$", "i");
    out.push({ re, literal: t });
  }
  return out;
}

function findFact(fact: Fact, files: CodeFile[]): FactHit[] {
  const hits: FactHit[] = [];
  for (const f of files) {
    const text = f.code;
    let found = false;
    if (fact.kind === "amount") found = amountRegex(fact.value).test(text);
    else if (fact.kind === "ident") found = text.includes(fact.value);
    else found = norm(text).includes(norm(fact.value));
    if (found) {
      hits.push({ file: f.filename, test: f.test, how: "exact" });
      continue;
    }
    if (fact.kind === "text") {
      const t = templateMatchers(text).find((x) => x.re.test(fact.value.trim()));
      if (t) hits.push({ file: f.filename, test: f.test, how: "template", line: "`" + t.literal.slice(0, 200) + "`" });
    }
  }
  if (hits.length || fact.kind !== "text") return hits;
  // Text built at runtime (templates): most of its words on one line.
  const want = words(fact.value);
  if (want.length < 3) return hits;
  for (const f of files) {
    for (const line of f.code.split("\n")) {
      const have = new Set(words(line));
      const share = want.filter((w) => have.has(w)).length / want.length;
      if (share >= 0.75) {
        hits.push({ file: f.filename, test: f.test, how: "partial", line: line.trim().slice(0, 200) });
        break;
      }
    }
  }
  return hits;
}

/** Amounts in comments that do appear in the code: the likely explanation for a missing amount. */
function explainAmount(fact: Fact, comments: TicketComment[], files: CodeFile[]): AmountExplanation | null {
  for (const c of comments) {
    for (const m of c.body.matchAll(/\$\s?(\d+(?:\.\d{1,2})?)/g)) {
      if (m[1] === fact.value) continue;
      if (files.some((f) => !f.test && amountRegex(m[1]!).test(f.code)))
        return { author: c.author, created: c.created, amountInCode: m[1]!, body: c.body.slice(0, 1000) };
    }
  }
  return null;
}

/**
 * @param ticket  a Ticket (web/core/jira.ts)
 * @param files   [{ repo, filename, ref, test, source }] the ticket's changed files, already read
 */
export function analyzeMismatches(ticket: Pick<Ticket, "key" | "acceptanceCriteria" | "comments">, sourceFiles: SourceFileLike[]): MismatchAnalysis {
  const files: CodeFile[] = sourceFiles.filter((f) => CODE_EXT.test(f.filename)).map((f) => ({ ...f, code: stripComments(f.source, f.filename) }));
  if (!files.length) {
    return { key: ticket.key, hasCode: false, criteria: [], summary: { mismatches: 0, partial: 0, unchecked: ticket.acceptanceCriteria.length } };
  }
  const criteria = ticket.acceptanceCriteria.map((text, i): CriterionCheck => {
    const facts = extractFacts(text).map((fact): CheckedFact => {
      const hits = findFact(fact, files);
      const inSource = hits.filter((h) => !h.test);
      let status: FactStatus;
      if (inSource.some((h) => h.how === "exact" || h.how === "template")) status = "match";
      else if (inSource.length) status = "partial";
      else if (hits.length) status = "tests-only";
      else status = "missing";
      const explanation = status === "missing" && fact.kind === "amount" ? explainAmount(fact, ticket.comments, files) : null;
      return { ...fact, status, hits, explanation };
    });
    let status: CriterionStatus = "unchecked"; // nothing checkable in this criterion
    if (facts.length) {
      if (facts.some((f) => f.status === "missing")) status = "mismatch";
      else if (facts.some((f) => f.status === "partial" || f.status === "tests-only")) status = "partial";
      else status = "match";
    }
    return { index: i + 1, text, status, facts };
  });

  return {
    key: ticket.key,
    hasCode: true,
    files: files.map(({ code, source, ...f }) => f as FileToRead),
    criteria,
    summary: {
      mismatches: criteria.filter((c) => c.status === "mismatch").length,
      partial: criteria.filter((c) => c.status === "partial").length,
      unchecked: criteria.filter((c) => c.status === "unchecked").length,
    },
  };
}
