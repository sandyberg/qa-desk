// Server side of validation: loads the schemas from disk; the checks live in web/core/validate.ts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validate, validateTestCase as check } from "../../web/core/validate.ts";
import type { JsonSchema } from "../../web/core/validate.ts";
import type { TestCase } from "../../web/core/types.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
// The test-case format belongs to the build-test-cases skill; the result format to the app.
export const testCaseSchema: JsonSchema & { properties: Record<string, JsonSchema> } = JSON.parse(fs.readFileSync(path.join(ROOT, "plugins", "qa-tools", "skills", "build-test-cases", "test-case.schema.json"), "utf8"));
export const testResultSchema: JsonSchema = JSON.parse(fs.readFileSync(path.join(ROOT, "app", "schemas", "test-result.schema.json"), "utf8"));
export { validate };
export const validateTestCase = (tc: TestCase): string[] => check(testCaseSchema, tc);
export const validateTestResult = (r: unknown): string[] => validate(testResultSchema, r);
