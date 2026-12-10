#!/usr/bin/env node
// QA Desk local server: JSON API over the connectors + the web UI. Local only, one tester.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildConnectors } from "./connectors/index.ts";
import { codeKeys } from "../web/core/jira.ts";
import { ticketFlags } from "./features/flags.ts";
import { ticketMismatches } from "./features/mismatches.ts";
import { TestCaseStore, coverage } from "./testcases/store.ts";
import { buildTestCases } from "./features/build-test-cases.ts";
import { makeClaudeRunner } from "./claude/claude-runner.ts";
import { RunStore } from "./testcases/runs.ts";
import { validateTestResult } from "./testcases/validate.ts";
import { bundleWeb } from "../scripts/bundle-web.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { QaDeskConfig, TestResult } from "../web/core/types.ts";

type HttpError = Error & { status?: number };
type Route = [method: string, path: RegExp, handler: (params: string[], req: IncomingMessage) => Promise<unknown>];

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB_DIR = path.join(APP_DIR, "web");
const HOST = "127.0.0.1";
const PORT = Number(process.env.QADESK_PORT || 4200);
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };

const config: QaDeskConfig = JSON.parse(fs.readFileSync(path.join(APP_DIR, "qadesk.config.json"), "utf8"));
const connectors = buildConnectors(config, APP_DIR);
const testCases = new TestCaseStore({ dir: path.join(APP_DIR, "data", "testcases") });
const runClaude = makeClaudeRunner({ bin: config.claude?.bin });
const AUTO_QA_ALLOWLIST = path.join(APP_DIR, "..", "auto-qa", "config", "allowed-urls.json");
const targetOrigins = () => {
  try {
    return JSON.parse(fs.readFileSync(AUTO_QA_ALLOWLIST, "utf8")).targetOrigins || [];
  } catch {
    return [];
  }
};
const generating = new Set<string>();
const runs = new RunStore({ dir: path.join(APP_DIR, "data", "runs") });
const bad = (msg: string, status = 400): HttpError => Object.assign(new Error(msg), { status });

// The parsed body; each route checks what it needs from it.
async function readJson<T = Record<string, unknown>>(req: IncomingMessage, limit = 256 * 1024): Promise<T> {
  if (!/^application\/json\b/.test(req.headers["content-type"] || "")) throw bad("Send JSON", 415);
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw bad("Body too large", 413);
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw bad("Bad JSON");
  }
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

const routes: Route[] = [
  ["GET", /^\/api\/status$/, async () => ({
    projects: connectors.projects,
    tracker: await connectors.tracker.status(),
    code: await connectors.code.status(),
    flags: await connectors.flags.status(),
  })],
  ["GET", /^\/api\/projects\/([A-Z][A-Z0-9_]*)\/tickets$/, async ([project]) => {
    if (!connectors.projects.includes(project)) throw Object.assign(new Error("Unknown project"), { status: 404 });
    return connectors.tracker.listTickets(project);
  }],
  ["GET", /^\/api\/tickets\/([A-Z][A-Z0-9_]*-\d+)$/, async ([key]) => {
    const t = await connectors.tracker.getTicket(key);
    if (!t) throw Object.assign(new Error("Ticket not found"), { status: 404 });
    return t;
  }],
  ["GET", /^\/api\/tickets\/([A-Z][A-Z0-9_]*-\d+)\/code$/, async ([key]) => {
    const t = await connectors.tracker.getTicket(key);
    return connectors.code.locate(key, { extraRepos: t?.links.repos || [], also: t ? codeKeys(t, config.code?.linkedTickets) : [] });
  }],
  ["GET", /^\/api\/tickets\/([A-Z][A-Z0-9_]*-\d+)\/mismatches$/, async ([key]) => {
    const t = await connectors.tracker.getTicket(key);
    if (!t) throw Object.assign(new Error("Ticket not found"), { status: 404 });
    return ticketMismatches(t, connectors);
  }],
  ["GET", /^\/api\/tickets\/([A-Z][A-Z0-9_]*-\d+)\/testcases$/, async ([key]) => {
    const t = await connectors.tracker.getTicket(key);
    if (!t) throw Object.assign(new Error("Ticket not found"), { status: 404 });
    const { cases, invalid } = testCases.list(key);
    return { cases, invalid, drafts: testCases.listDrafts(key), generating: generating.has(key), coverage: coverage(t, cases) };
  }],
  ["POST", /^\/api\/tickets\/([A-Z][A-Z0-9_]*-\d+)\/testcases\/generate$/, async ([key]) => {
    if (generating.has(key)) throw Object.assign(new Error(`Already writing test cases for ${key}`), { status: 409 });
    const t = await connectors.tracker.getTicket(key);
    if (!t) throw Object.assign(new Error("Ticket not found"), { status: 404 });
    generating.add(key);
    try {
      return await buildTestCases(t, {
        code: connectors.code,
        flags: connectors.flags,
        store: testCases,
        runClaude,
        targetOrigins: targetOrigins(),
        environments: config.environments || [],
      });
    } finally {
      generating.delete(key);
    }
  }],
  ["GET", /^\/api\/tickets\/([A-Z][A-Z0-9_]*-\d+)\/runs$/, async ([key]) => ({ runs: runs.list(key) })],
  ["POST", /^\/api\/tickets\/([A-Z][A-Z0-9_]*-\d+)\/runs$/, async ([key], req) => {
    const r = await readJson<TestResult>(req);
    const errors = validateTestResult(r);
    if (errors.length) throw bad(`Not a valid test result: ${errors.slice(0, 3).join("; ")}`);
    if (r.ticket !== key || !r.caseId.startsWith(`${key}-TC`)) throw bad("Result is for another ticket");
    return runs.add(key, r);
  }],
  ["POST", /^\/api\/tickets\/([A-Z][A-Z0-9_]*-\d+)\/comment$/, async ([key], req) => {
    if (connectors.tracker.readOnly) throw bad("Jira isn't connected (showing a snapshot). Run npm run jira:login.", 409);
    const { markdown } = await readJson(req);
    if (typeof markdown !== "string" || !markdown.trim() || markdown.length > 20000) throw bad("Comment must be 1-20000 characters");
    await connectors.tracker.addComment(key, markdown);
    return { ok: true };
  }],
  ["POST", /^\/api\/tickets\/([A-Z][A-Z0-9_]*-\d+)\/drafts\/([A-Z][A-Z0-9_]*-\d+-TC\d+)\/approve$/, async ([key, id]) => testCases.approveDraft(key, id)],
  ["POST", /^\/api\/tickets\/([A-Z][A-Z0-9_]*-\d+)\/drafts\/([A-Z][A-Z0-9_]*-\d+-TC\d+)\/discard$/, async ([key, id]) => testCases.discardDraft(key, id)],
  ["GET", /^\/api\/tickets\/([A-Z][A-Z0-9_]*-\d+)\/flags$/, async ([key]) => {
    const t = await connectors.tracker.getTicket(key);
    if (!t) throw Object.assign(new Error("Ticket not found"), { status: 404 });
    return ticketFlags(t, connectors);
  }],
];

// Writes need our custom header (a cross-site form or fetch can't send it without a CORS
// preflight we never answer) and, when the browser sends one, our own Origin.
function writeAllowed(req: IncomingMessage): boolean {
  if (req.method === "GET") return true;
  if (req.headers["x-qa-desk"] !== "1") return false;
  const origin = req.headers.origin;
  return !origin || ALLOWED_HOSTS.has(origin.replace(/^http:\/\//, ""));
}

async function handleApi(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  if (!writeAllowed(req)) return json(res, 403, { error: "Forbidden" });
  for (const [method, re, fn] of routes) {
    const m = pathname.match(re);
    if (m && req.method === method) {
      try {
        return json(res, 200, await fn(m.slice(1), req));
      } catch (e) {
        return json(res, (e as HttpError).status || 500, { error: (e as HttpError).message });
      }
    }
  }
  json(res, 404, { error: "Not found" });
}

function serveStatic(res: ServerResponse, pathname: string) {
  // The page's code: web/main.ts and web/core/, bundled on each request so an edit shows on reload.
  if (pathname === "/app.js") {
    bundleWeb().then(
      (js) => res.writeHead(200, { "content-type": TYPES[".js"], "cache-control": "no-store" }).end(js),
      (e: Error) => res.writeHead(500, { "content-type": "text/plain" }).end(`Could not bundle the page: ${e.message}`),
    );
    return;
  }
  const rel = pathname === "/" ? "/index.html" : pathname;
  const file = path.join(WEB_DIR, path.normalize(rel));
  if (!file.startsWith(WEB_DIR + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (err, data) => {
    if (err) {
      // Single-page app: unknown non-file paths get the shell.
      if (!path.extname(rel)) return serveStatic(res, "/");
      return res.writeHead(404).end("Not found");
    }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" }).end(data);
  });
}

http
  .createServer((req, res) => {
    // Block DNS-rebinding: only answer to our own host names.
    if (!ALLOWED_HOSTS.has(req.headers.host || "")) return res.writeHead(421).end("Wrong host");
    const { pathname } = new URL(req.url!, `http://${HOST}`);
    if (pathname.startsWith("/api/")) return handleApi(req, res, pathname);
    if (req.method !== "GET") return res.writeHead(405).end();
    serveStatic(res, decodeURIComponent(pathname));
  })
  .listen(PORT, HOST, () => console.log(`QA Desk on http://${HOST}:${PORT}/  (tracker: ${connectors.tracker.name})`));
