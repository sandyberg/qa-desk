// Test cases live as JSON files, one per ticket: data/testcases/<KEY>.json (an array of cases).
// Drafts from build-test-cases wait in data/drafts/<KEY>.json until the tester approves or discards them.
import fs from "node:fs";
import path from "node:path";
import { validateTestCase } from "./validate.ts";
import { ISSUE_KEY } from "../connectors/tracker/normalize.ts";
import type { TestCase, Ticket } from "../../web/core/types.ts";

/** A file's cases that failed the schema: shown to the tester, never used. */
export interface InvalidCase {
  id: string;
  errors: string[];
}

export interface CriterionCoverage {
  index: number;
  text: string;
  coveredBy: string[];
  covered: boolean;
}

const CASE_ID = /^[A-Z][A-Z0-9_]*-\d+-TC\d+$/;

// Files hold what people wrote: TestCase-shaped, but checked by validateTestCase before use.
function readArray(file: string): TestCase[] {
  if (!fs.existsSync(file)) return [];
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  return Array.isArray(raw) ? raw : [raw];
}

function writeArray(file: string, items: TestCase[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(items, null, 2) + "\n");
  fs.renameSync(tmp, file);
}

export class TestCaseStore {
  dir: string;
  draftsDir: string;

  constructor({ dir, draftsDir = path.join(path.dirname(dir), "drafts") }: { dir: string; draftsDir?: string }) {
    this.dir = dir;
    this.draftsDir = draftsDir;
  }

  #key(ticketKey: string): string {
    if (!ISSUE_KEY.test(ticketKey)) throw new Error(`Bad issue key: ${ticketKey}`);
    return ticketKey;
  }

  list(ticketKey: string): { cases: TestCase[]; invalid: InvalidCase[] } {
    const file = path.join(this.dir, `${this.#key(ticketKey)}.json`);
    let raw: TestCase[];
    try {
      raw = readArray(file);
    } catch (e) {
      return { cases: [], invalid: [{ id: `${ticketKey}.json`, errors: [`Not valid JSON: ${(e as Error).message}`] }] };
    }
    const cases: TestCase[] = [];
    const invalid: InvalidCase[] = [];
    for (const tc of raw) {
      const errors = validateTestCase(tc);
      if (!errors.length && tc.ticket !== ticketKey) errors.push(`$.ticket: is ${tc.ticket}, file is for ${ticketKey}`);
      if (errors.length) invalid.push({ id: tc?.id || "(no id)", errors });
      else cases.push(tc);
    }
    return { cases, invalid };
  }

  listDrafts(ticketKey: string): TestCase[] {
    try {
      return readArray(path.join(this.draftsDir, `${this.#key(ticketKey)}.json`));
    } catch {
      return [];
    }
  }

  addDrafts(ticketKey: string, drafts: TestCase[]): void {
    if (!drafts.length) return;
    const file = path.join(this.draftsDir, `${this.#key(ticketKey)}.json`);
    writeArray(file, [...this.listDrafts(ticketKey), ...drafts]);
  }

  #takeDraft(ticketKey: string, caseId: string): TestCase {
    if (!CASE_ID.test(caseId)) throw new Error(`Bad test case id: ${caseId}`);
    const drafts = this.listDrafts(ticketKey);
    const draft = drafts.find((d) => d.id === caseId);
    if (!draft) throw Object.assign(new Error(`No draft ${caseId}`), { status: 404 });
    writeArray(path.join(this.draftsDir, `${ticketKey}.json`), drafts.filter((d) => d.id !== caseId));
    return draft;
  }

  approveDraft(ticketKey: string, caseId: string): TestCase {
    const draft = this.listDrafts(this.#key(ticketKey)).find((d) => d.id === caseId);
    if (!draft) throw Object.assign(new Error(`No draft ${caseId}`), { status: 404 });
    const errors = validateTestCase(draft);
    if (errors.length) throw Object.assign(new Error(`Draft isn't valid: ${errors.join("; ")}`), { status: 400 });
    const file = path.join(this.dir, `${ticketKey}.json`);
    const cases = readArray(file);
    if (cases.some((c) => c.id === caseId)) throw Object.assign(new Error(`${caseId} already exists`), { status: 409 });
    writeArray(file, [...cases, draft]);
    this.#takeDraft(ticketKey, caseId);
    return draft;
  }

  discardDraft(ticketKey: string, caseId: string): TestCase {
    return this.#takeDraft(this.#key(ticketKey), caseId);
  }
}

/** Which acceptance criteria have no test case covering them? */
export function coverage(ticket: Pick<Ticket, "acceptanceCriteria">, cases: Pick<TestCase, "id" | "covers">[]): CriterionCoverage[] {
  const covered = new Set(cases.flatMap((c) => c.covers || []));
  return ticket.acceptanceCriteria.map((text, i) => ({ index: i + 1, text, coveredBy: cases.filter((c) => (c.covers || []).includes(i + 1)).map((c) => c.id), covered: covered.has(i + 1) }));
}
