import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateTestCase, validateTestResult } from "../server/testcases/validate.ts";
import { TestCaseStore, coverage } from "../server/testcases/store.ts";
import type { TestCase } from "../web/core/types.ts";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const good: TestCase = { id: "KAN-1-TC9", ticket: "KAN-1", title: "Works", level: "e2e", automation: "auto-qa", url: "http://127.0.0.1:4180/", account: "Guest", covers: [1], steps: ["Do"], checks: [{ check: "Done" }] };

test("all example test cases in data/testcases are valid", () => {
  const dir = path.join(APP, "data/testcases");
  for (const f of fs.readdirSync(dir)) for (const tc of JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"))) assert.deepEqual(validateTestCase(tc), [], tc.id);
});

test("validateTestCase reports each problem", () => {
  assert.deepEqual(validateTestCase(good), []);
  const errs = validateTestCase({ ...good, id: "KAN-2-TC1", level: "smoke", steps: [""], checks: [{ guards: "x" }], url: "javascript:x", extra: 1 } as unknown as TestCase); // invalid on purpose
  assert.ok(errs.some((e) => e.startsWith("$.level")));
  assert.ok(errs.some((e) => e === "$.checks[0].check: required"), errs.join("\n"));
  assert.ok(errs.some((e) => e.startsWith("$.url")));
  assert.ok(errs.some((e) => e === "$.extra: not allowed"));
  assert.deepEqual(validateTestCase({ ...good, id: "KAN-2-TC1" }), ["$.id: must start with KAN-1-TC"]);
});

test("validateTestResult", () => {
  const r = { caseId: "KAN-1-TC1", ticket: "KAN-1", status: "fail", runner: "auto-qa", finishedAt: new Date().toISOString(), checks: [{ index: 1, status: "fail", observed: "x" }], review: { state: "pending" } };
  assert.deepEqual(validateTestResult(r), []);
  assert.ok(validateTestResult({ ...r, status: "error" }).length);
});

test("store skips invalid cases and reports them; coverage finds gaps", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qadesk-tc-"));
  fs.writeFileSync(path.join(dir, "KAN-1.json"), JSON.stringify([good, { ...good, id: "KAN-1-TC10", steps: [] }]));
  const { cases, invalid } = new TestCaseStore({ dir }).list("KAN-1");
  assert.deepEqual(cases.map((c) => c.id), ["KAN-1-TC9"]);
  assert.equal(invalid[0].id, "KAN-1-TC10");
  const cov = coverage({ acceptanceCriteria: ["a", "b"] }, cases);
  assert.deepEqual(cov.map((c) => c.covered), [true, false]);
  assert.throws(() => new TestCaseStore({ dir }).list("../etc"), /Bad issue key/);
});

test("humanSteps: step numbers of this case only (QAD-59)", () => {
  const tc = { ...good, steps: ["Sign in.", "Type the code from the email into \"Code\".", "Click \"Verify\"."] };
  assert.deepEqual(validateTestCase({ ...tc, humanSteps: [2] }), []);
  assert.deepEqual(validateTestCase({ ...tc, humanSteps: [4] }), ["$.humanSteps: step numbers must be 1 to 3"]);
  assert.ok(validateTestCase({ ...tc, humanSteps: [0] }).some((e) => e.startsWith("$.humanSteps")));
  assert.ok(validateTestCase({ ...tc, humanSteps: ["2"] } as unknown as TestCase) /* invalid on purpose */.some((e) => e.startsWith("$.humanSteps")));
});

test("a result can say a person is needed (QAD-59)", () => {
  const r = { caseId: "KAN-1-TC9", ticket: "KAN-1", status: "blocked", runner: "auto-qa", runId: "aq-1", finishedAt: "2026-12-04T00:00:00Z", summary: "", checks: [{ index: 1, status: "skipped" }] };
  assert.deepEqual(validateTestResult({ ...r, needsYou: { kind: "sign-in", detail: "An Okta sign-in page asked for a work email." } }), []);
  assert.ok(validateTestResult({ ...r, needsYou: { kind: "nap", detail: "x" } }).length);
});
