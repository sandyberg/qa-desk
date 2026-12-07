// Test cases live as JSON files, one per ticket: data/testcases/<KEY>.json (an array of cases).
// Drafts from build-test-cases wait in data/drafts/<KEY>.json until the tester approves or discards them.
import fs from "node:fs";
import path from "node:path";
import { validateTestCase } from "./validate.mjs";
import { ISSUE_KEY } from "../connectors/tracker/normalize.mjs";

const CASE_ID = /^[A-Z][A-Z0-9_]*-\d+-TC\d+$/;

function readArray(file) {
  if (!fs.existsSync(file)) return [];
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  return Array.isArray(raw) ? raw : [raw];
}

function writeArray(file, items) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(items, null, 2) + "\n");
  fs.renameSync(tmp, file);
}

export class TestCaseStore {
  constructor({ dir, draftsDir = path.join(path.dirname(dir), "drafts") }) {
    this.dir = dir;
    this.draftsDir = draftsDir;
  }

  #key(ticketKey) {
    if (!ISSUE_KEY.test(ticketKey)) throw new Error(`Bad issue key: ${ticketKey}`);
    return ticketKey;
  }

  list(ticketKey) {
    const file = path.join(this.dir, `${this.#key(ticketKey)}.json`);
    let raw;
    try {
      raw = readArray(file);
    } catch (e) {
      return { cases: [], invalid: [{ id: `${ticketKey}.json`, errors: [`Not valid JSON: ${e.message}`] }] };
    }
    const cases = [];
    const invalid = [];
    for (const tc of raw) {
      const errors = validateTestCase(tc);
      if (!errors.length && tc.ticket !== ticketKey) errors.push(`$.ticket: is ${tc.ticket}, file is for ${ticketKey}`);
      if (errors.length) invalid.push({ id: tc?.id || "(no id)", errors });
      else cases.push(tc);
    }
    return { cases, invalid };
  }

  listDrafts(ticketKey) {
    try {
      return readArray(path.join(this.draftsDir, `${this.#key(ticketKey)}.json`));
    } catch {
      return [];
    }
  }

  addDrafts(ticketKey, drafts) {
    if (!drafts.length) return;
    const file = path.join(this.draftsDir, `${this.#key(ticketKey)}.json`);
    writeArray(file, [...this.listDrafts(ticketKey), ...drafts]);
  }

  #takeDraft(ticketKey, caseId) {
    if (!CASE_ID.test(caseId)) throw new Error(`Bad test case id: ${caseId}`);
    const drafts = this.listDrafts(ticketKey);
    const draft = drafts.find((d) => d.id === caseId);
    if (!draft) throw Object.assign(new Error(`No draft ${caseId}`), { status: 404 });
    writeArray(path.join(this.draftsDir, `${ticketKey}.json`), drafts.filter((d) => d.id !== caseId));
    return draft;
  }

  approveDraft(ticketKey, caseId) {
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

  discardDraft(ticketKey, caseId) {
    return this.#takeDraft(this.#key(ticketKey), caseId);
  }
}

/** Which acceptance criteria have no test case covering them? */
export function coverage(ticket, cases) {
  const covered = new Set(cases.flatMap((c) => c.covers || []));
  return ticket.acceptanceCriteria.map((text, i) => ({ index: i + 1, text, coveredBy: cases.filter((c) => (c.covers || []).includes(i + 1)).map((c) => c.id), covered: covered.has(i + 1) }));
}
