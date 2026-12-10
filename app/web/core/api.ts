// API test cases: a case whose `kind` is "api" sends HTTP requests to the environment under test instead of clicking
// through a page. Shared by the page (shows each request as a curl command) and the helper (sends the requests and
// checks the `expect` rules). Plain JavaScript: no Node or browser APIs.
import type { ApiRequest, CheckExpect, TestCase } from "./types.ts";

/** One response as the helper recorded it; `error` when the request didn't get one. */
export interface ApiResponse {
  status?: number;
  headers?: Record<string, string>;
  body?: string;
  /** The parsed body, when it was JSON */
  json?: unknown;
  ms?: number;
  error?: string;
}

/** A check decided by its rule. */
export interface RuleVerdict {
  status: "pass" | "fail";
  observed: string;
}


export const METHODS: string[] = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
// Never put secrets in a test case: cases are shared with the team. Sign-in headers are refused for now.
const BLOCKED_HEADERS = /^(cookie|authorization|proxy-authorization|host|content-length)$/i;
export const MAX_BODY = 64 * 1024;

export const isApi = (tc: Partial<TestCase> | null | undefined): tc is TestCase & { kind: "api"; requests: ApiRequest[] } => tc?.kind === "api" && Array.isArray(tc.requests) && tc.requests.length > 0;

// Returns a problem in words, or null when the request is fine to send.
export function checkRequest(input: unknown): string | null {
  if (!input || typeof input !== "object") return "not a request";
  const r = input as Partial<Record<keyof ApiRequest, unknown>>;
  if (!METHODS.includes(r.method as string)) return `method must be one of ${METHODS.join(", ")}`;
  if (typeof r.path !== "string" || !r.path.startsWith("/") || r.path.startsWith("//") || /\s/.test(r.path) || r.path.length > 2000) return "path must start with one / and have no spaces";
  for (const [k, v] of Object.entries((r.headers || {}) as Record<string, unknown>)) {
    if (!/^[A-Za-z0-9-]{1,60}$/.test(k) || typeof v !== "string" || v.length > 1000 || /[\r\n]/.test(v)) return `bad header ${k}`;
    if (BLOCKED_HEADERS.test(k)) return `header ${k} isn't allowed in a test case (no secrets in cases)`;
  }
  if (r.body != null && JSON.stringify(r.body).length > MAX_BODY) return "body is too large";
  return null;
}

const q = (s: unknown) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const bodyText = (b: unknown): string | null => (b == null ? null : typeof b === "string" ? b : JSON.stringify(b));

// The request as a curl command a tester can paste into a terminal.
export function curlFor(base: string | null | undefined, r: ApiRequest): string {
  const url = String(base || "").replace(/\/+$/, "") + r.path;
  const parts = ["curl", "-i"];
  if (r.method !== "GET") parts.push("-X", r.method);
  const headers: Record<string, string> = { ...(r.headers || {}) };
  const body = bodyText(r.body);
  if (body != null && typeof r.body !== "string" && !Object.keys(headers).some((h) => /^content-type$/i.test(h))) headers["Content-Type"] = "application/json";
  for (const [k, v] of Object.entries(headers)) parts.push("-H", q(`${k}: ${v}`));
  if (body != null) parts.push("--data", q(body));
  parts.push(q(url));
  return parts.join(" ");
}

// What fetch() needs to send the request.
export function fetchArgs(base: string, r: ApiRequest): [string, RequestInit] {
  const headers: Record<string, string> = { ...(r.headers || {}) };
  const body = bodyText(r.body);
  if (body != null && typeof r.body !== "string" && !Object.keys(headers).some((h) => /^content-type$/i.test(h))) headers["Content-Type"] = "application/json";
  return [String(base).replace(/\/+$/, "") + r.path, { method: r.method, headers, body: body ?? undefined, redirect: "manual" }];
}

// "features.promo-codes.defaultValue", "items.0.id". Keys are split on dots only.
export function getPath(obj: unknown, path: string): { found: false } | { found: true; value: unknown } {
  let cur: unknown = obj;
  for (const k of String(path).split(".")) {
    if (cur == null || typeof cur !== "object" || !(k in cur)) return { found: false };
    cur = (cur as Record<string, unknown>)[k];
  }
  return { found: true, value: cur };
}

const show = (v: unknown): string => (typeof v === "string" ? JSON.stringify(v) : JSON.stringify(v) ?? String(v));

// Checks one `expect` rule against the responses ({status, headers, body, json}). Returns {status, observed}:
// pass or fail when the rule decides it, null when the check has no rule (someone has to judge it).
export function judgeExpect(expect: CheckExpect | null | undefined, responses: ApiResponse[]): RuleVerdict | null {
  if (!expect) return null;
  const i = (expect.request || responses.length) - 1, res = responses[i];
  const label = responses.length > 1 ? `Request ${i + 1}: ` : "";
  if (!res) return { status: "fail", observed: `${label}no response` };
  if (res.error) return { status: "fail", observed: `${label}${res.error}` };
  const fails: string[] = [], saw: string[] = [];
  if (expect.status != null) {
    saw.push(`status ${res.status}`);
    if (res.status !== expect.status) fails.push(`expected status ${expect.status}`);
  }
  if (expect.header) {
    const v = res.headers?.[String(expect.header.name).toLowerCase()];
    saw.push(`${expect.header.name}: ${v ?? "(missing)"}`);
    if (v == null || (expect.header.contains != null && !v.includes(expect.header.contains))) fails.push(`expected ${expect.header.name} to contain ${show(expect.header.contains ?? "")}`);
  }
  if (expect.path != null) {
    if (res.json === undefined) { saw.push("body isn't JSON"); fails.push(`expected JSON with ${expect.path}`); }
    else {
      const got = getPath(res.json, expect.path);
      saw.push(`${expect.path} = ${got.found ? show(got.value) : "(missing)"}`);
      if ("equals" in expect && (!got.found || JSON.stringify(got.value) !== JSON.stringify(expect.equals))) fails.push(`expected ${show(expect.equals)}`);
      if (expect.exists === true && !got.found) fails.push("expected it to be there");
      if (expect.exists === false && got.found) fails.push("expected it to be missing");
    }
  }
  if (expect.bodyContains != null) {
    const has = String(res.body || "").includes(expect.bodyContains);
    saw.push(`body ${has ? "contains" : "doesn't contain"} ${show(expect.bodyContains)}`);
    if (!has) fails.push(`expected the body to contain ${show(expect.bodyContains)}`);
  }
  if (!saw.length) return null;
  return { status: fails.length ? "fail" : "pass", observed: label + saw.join(", ") + (fails.length ? ` (${fails.join("; ")})` : "") };
}

// The run's record: each request as curl, then what came back. Kept as the evidence for API cases.
export function transcript(base: string | null | undefined, requests: ApiRequest[], responses: (ApiResponse | undefined)[], max = 20000): string {
  const out = requests.map((r, i) => {
    const res = responses[i];
    const head = res?.error ? `→ ${res.error}` : res ? `→ ${res.status}${res.headers?.["content-type"] ? `  ${res.headers["content-type"]}` : ""}${res.ms != null ? `  (${res.ms} ms)` : ""}` : "→ not sent";
    const body = res?.body ? "\n" + (res.body.length > 4000 ? res.body.slice(0, 4000) + "\n… (cut)" : res.body) : "";
    return `$ ${curlFor(base, r)}\n${head}${body}`;
  }).join("\n\n");
  return out.length > max ? out.slice(0, max) + "\n… (cut)" : out;
}
