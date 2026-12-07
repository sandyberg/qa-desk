// Server side of validation: loads the schemas from disk; the checks live in web/core/validate.js.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validate, validateTestCase as check } from "../../web/core/validate.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
// The test-case format belongs to the build-test-cases skill; the result format to the app.
export const testCaseSchema = JSON.parse(fs.readFileSync(path.join(ROOT, "plugins", "qa-tools", "skills", "build-test-cases", "test-case.schema.json"), "utf8"));
export const testResultSchema = JSON.parse(fs.readFileSync(path.join(ROOT, "app", "schemas", "test-result.schema.json"), "utf8"));
export { validate };
export const validateTestCase = (tc) => check(testCaseSchema, tc);
export const validateTestResult = (r) => validate(testResultSchema, r);
