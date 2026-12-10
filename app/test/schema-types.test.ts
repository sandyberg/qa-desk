// The TypeScript types in app/schemas/ must name the same fields as the JSON schemas they mirror.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { TestCase, TestCheck, CheckExpect, ApiRequest, CaseCommand } from "../schemas/test-case.ts";
import type { TestResult, CheckResult, Review, NeedsYou } from "../schemas/test-result.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p: string) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));
const caseSchema = read("plugins/qa-tools/skills/build-test-cases/test-case.schema.json");
const resultSchema = read("app/schemas/test-result.schema.json");

// `satisfies Record<keyof T, true>` makes the compiler reject a missing or extra key; the test compares with the schema.
const keys = (o: object) => Object.keys(o).sort();
const props = (s: { properties: object }) => keys(s.properties);

const CASE = { id: true, ticket: true, title: true, level: true, automation: true, kind: true, account: true, environment: true, url: true, covers: true, preconditions: true, data: true, flags: true, steps: true, checks: true, tags: true, notes: true, source: true, requests: true, humanSteps: true, command: true } satisfies Record<keyof TestCase, true>;
const CHECK = { check: true, guards: true, expect: true } satisfies Record<keyof TestCheck, true>;
const EXPECT = { request: true, status: true, path: true, equals: true, exists: true, bodyContains: true, header: true, exitCode: true, outputContains: true, outputLacks: true } satisfies Record<keyof CheckExpect, true>;
const REQUEST = { method: true, path: true, headers: true, body: true } satisfies Record<keyof ApiRequest, true>;
const COMMAND = { name: true, args: true, ref: true } satisfies Record<keyof CaseCommand, true>;
const RESULT = { caseId: true, ticket: true, status: true, runner: true, runId: true, environment: true, finishedAt: true, summary: true, by: true, checks: true, review: true, transcript: true, needsYou: true } satisfies Record<keyof TestResult, true>;
const RESULT_CHECK = { index: true, status: true, observed: true, evidence: true, note: true } satisfies Record<keyof CheckResult, true>;
const REVIEW = { state: true, by: true, at: true, note: true } satisfies Record<keyof Review, true>;
const NEEDS_YOU = { kind: true, step: true, detail: true } satisfies Record<keyof NeedsYou, true>;

test("TestCase type matches test-case.schema.json", () => {
  const p = caseSchema.properties;
  assert.deepEqual(keys(CASE), props(caseSchema));
  assert.deepEqual(keys(CHECK), props(p.checks.items));
  assert.deepEqual(keys(EXPECT), props(p.checks.items.properties.expect));
  assert.deepEqual(keys(REQUEST), props(p.requests.items));
  assert.deepEqual(keys(COMMAND), props(p.command));
});

test("TestResult type matches test-result.schema.json", () => {
  const p = resultSchema.properties;
  assert.deepEqual(keys(RESULT), props(resultSchema));
  assert.deepEqual(keys(RESULT_CHECK), props(p.checks.items));
  assert.deepEqual(keys(REVIEW), props(p.review));
  assert.deepEqual(keys(NEEDS_YOU), props(p.needsYou));
});
