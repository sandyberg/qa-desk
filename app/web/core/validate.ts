// Validates data against the JSON Schema subset QA Desk's schemas use:
// type, required, properties, additionalProperties (false | schema), enum, pattern, format uri,
// minLength, minItems, minimum, items. Returns a list of "path: problem" strings.
// Shared by the page and the server (no Node or browser APIs).
import type { TestCase } from "./types.ts";

/** The JSON Schema subset QA Desk's schemas use. */
export interface JsonSchema {
  type?: string | string[];
  enum?: unknown[];
  required?: string[];
  properties?: Record<string, JsonSchema>;
  additionalProperties?: boolean | JsonSchema;
  items?: JsonSchema;
  pattern?: string;
  format?: string;
  minLength?: number;
  minItems?: number;
  minimum?: number;
  [k: string]: unknown;
}

function typeOf(v: unknown): string {
  if (Array.isArray(v)) return "array";
  if (v === null) return "null";
  if (Number.isInteger(v)) return "integer";
  return typeof v;
}

function typeOk(want: string | string[], v: unknown): boolean {
  const t = typeOf(v);
  return ([] as string[]).concat(want).some((w) => w === t || (w === "number" && t === "integer"));
}

export function validate(schema: JsonSchema, value: unknown, at = "$"): string[] {
  const errs: string[] = [];
  if (schema.enum && !schema.enum.includes(value)) errs.push(`${at}: must be one of ${schema.enum.join(", ")}`);
  if (schema.type && !typeOk(schema.type, value)) return [...errs, `${at}: must be ${([] as string[]).concat(schema.type).join(" or ")}`];
  if (typeof value === "string") {
    if (schema.minLength != null && value.length < schema.minLength) errs.push(`${at}: too short`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errs.push(`${at}: doesn't match ${schema.pattern}`);
    if (schema.format === "uri" && !/^https?:\/\/\S+$/.test(value)) errs.push(`${at}: must be an http(s) URL`);
  }
  if (typeof value === "number" && schema.minimum != null && value < schema.minimum) errs.push(`${at}: must be ≥ ${schema.minimum}`);
  if (Array.isArray(value)) {
    if (schema.minItems != null && value.length < schema.minItems) errs.push(`${at}: needs at least ${schema.minItems} item(s)`);
    if (schema.items) value.forEach((v, i) => errs.push(...validate(schema.items!, v, `${at}[${i}]`)));
  }
  if (typeOf(value) === "object") {
    const obj = value as Record<string, unknown>;
    for (const k of schema.required || []) if (!(k in obj)) errs.push(`${at}.${k}: required`);
    const props = schema.properties || {};
    for (const [k, v] of Object.entries(obj)) {
      if (props[k]) errs.push(...validate(props[k]!, v, `${at}.${k}`));
      else if (schema.additionalProperties === false) errs.push(`${at}.${k}: not allowed`);
      else if (typeof schema.additionalProperties === "object") errs.push(...validate(schema.additionalProperties, v, `${at}.${k}`));
    }
  }
  return errs;
}

export function validateTestCase(schema: JsonSchema, tc: TestCase): string[] {
  const errs = validate(schema, tc);
  if (!errs.length && !tc.id.startsWith(`${tc.ticket}-TC`)) errs.push(`$.id: must start with ${tc.ticket}-TC`);
  if (!errs.length && (tc.humanSteps || []).some((n) => n > tc.steps.length)) errs.push(`$.humanSteps: step numbers must be 1 to ${tc.steps.length}`);
  return errs;
}
