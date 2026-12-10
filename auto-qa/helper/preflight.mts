// QAD-10: pre-flight checks before Auto QA. Each check says what's wrong and the one thing to do about it, so a run
// fails here, before Chrome opens, instead of partway through. Nothing here reads or returns credentials: the Claude
// login check reports only whether you're signed in and how (a claude.ai login is required; API keys can't drive Chrome).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PreflightCheck, PreflightResult } from "../../app/web/core/types.ts";

const CACHE_MS = 60 * 1000;
let cache: { at: number; checks: PreflightCheck[] } | null = null; // { at, checks } for the checks that don't depend on the target

const NATIVE_HOST_DIRS: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: [path.join(os.homedir(), "Library", "Application Support", "Google", "Chrome", "NativeMessagingHosts")],
  linux: [path.join(os.homedir(), ".config", "google-chrome", "NativeMessagingHosts")],
};
const CLAUDE_IN_CHROME_HOST = "com.anthropic.claude_code_browser_extension.json";

export interface RunOutput {
  ok: boolean;
  out: string;
  err: string;
  missing: boolean;
}
export type RunFn = (bin: string, args: string[], opts?: { env?: NodeJS.ProcessEnv }) => RunOutput;

/** What machineChecks() and targetCheck() read from the outside world; tests replace these. */
export interface PreflightDeps {
  claudeBin?: string;
  ghBin?: string;
  platform?: NodeJS.Platform;
  run?: RunFn;
  exists?: (p: string) => boolean;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: (url: string, init: RequestInit) => Promise<{ status: number }>;
  timeoutMs?: number;
}

function runQuiet(bin: string, args: string[], { env }: { env?: NodeJS.ProcessEnv } = {}): RunOutput {
  try {
    const r = spawnSync(bin, args, { encoding: "utf8", timeout: 15000, env: env || process.env });
    return { ok: !r.error && r.status === 0, out: r.stdout || "", err: r.stderr || "", missing: (r.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT" };
  } catch (e) {
    return { ok: false, out: "", err: String((e as Error | undefined)?.message || e), missing: false };
  }
}

/** The checks that don't depend on which site is tested. `deps` lets tests replace the outside world. */
export function machineChecks({ claudeBin = "claude", ghBin = "gh", platform = process.platform, run = runQuiet, exists = fs.existsSync, env = process.env }: PreflightDeps = {}): PreflightCheck[] {
  const checks: PreflightCheck[] = [];
  const add = (id: string, label: string, status: PreflightCheck["status"], detail: string, fix = "", blocks: string[] = []) => checks.push({ id, label, status, detail, fix, blocks });

  const ver = run(claudeBin, ["--version"]);
  if (!ver.ok) add("claude", "Claude Code", "fail", ver.missing ? "Claude Code isn't installed for the helper." : `Claude Code didn't start: ${ver.err.trim().slice(0, 200)}`, "Install Claude Code (claude.ai/code), then run auto-qa/helper/install.sh again.", ["auto"]);
  else add("claude", "Claude Code", "ok", `Installed (${ver.out.trim().split(/\s/)[0] || "version unknown"}).`);

  if (ver.ok) {
    const clean = { ...env };
    delete clean.ANTHROPIC_API_KEY;
    delete clean.ANTHROPIC_AUTH_TOKEN;
    const st = run(claudeBin, ["auth", "status", "--json"], { env: clean });
    let s: { loggedIn?: boolean; authMethod?: string; subscriptionType?: string } | null = null;
    try {
      s = JSON.parse(st.out);
    } catch {
      /* older Claude Code: no auth status */
    }
    if (!s) add("login", "Claude login", "warn", "Couldn't check the Claude login (update Claude Code to check it here).", "Run claude and sign in with /login using your claude.ai account.");
    else if (!s.loggedIn) add("login", "Claude login", "fail", "Claude Code isn't signed in.", "Run claude in Terminal and sign in with /login using your claude.ai account.", ["auto"]);
    else if (s.authMethod && s.authMethod !== "claude.ai") add("login", "Claude login", "fail", `Claude Code is signed in with ${s.authMethod}, not a claude.ai account. Claude in Chrome needs a claude.ai login.`, "Run claude, /logout, then /login with your claude.ai account.", ["auto"]);
    else add("login", "Claude login", "ok", `Signed in with a claude.ai account${s.subscriptionType ? ` (${s.subscriptionType} plan)` : ""}.`);
  }

  const dirs = NATIVE_HOST_DIRS[platform] || [];
  if (!dirs.length) add("chrome", "Claude in Chrome", "warn", "Can't check Claude in Chrome on this system.", "Install Claude in Chrome (claude.ai/chrome) and sign in.");
  else if (dirs.some((d) => exists(path.join(d, CLAUDE_IN_CHROME_HOST)))) add("chrome", "Claude in Chrome", "ok", "Installed. It must be signed in to the same claude.ai account and allowed on the site under test.");
  else add("chrome", "Claude in Chrome", "fail", "Claude in Chrome's connection to Claude Code isn't installed.", "Install Claude in Chrome (claude.ai/chrome), sign in, then restart Chrome once.", ["auto"]);

  const gh = run(ghBin, ["auth", "status"]);
  if (gh.missing) add("gh", "GitHub CLI", "warn", "gh isn't installed, so QA Desk can't read the ticket's code or deploys.", "Install gh (cli.github.com) and run gh auth login.", ["code"]);
  else if (!gh.ok) add("gh", "GitHub CLI", "warn", "gh isn't signed in, so QA Desk can't read the ticket's code or deploys.", "Run gh auth login.", ["code"]);
  else add("gh", "GitHub CLI", "ok", "Signed in; code is read with your own access, read-only.");

  if (platform === "darwin") {
    if (exists("/usr/bin/sips")) add("screenshots", "Screenshots", "ok", "Screenshots are shrunk to fit Chrome's message limit.");
    else add("screenshots", "Screenshots", "warn", "macOS sips is missing, so screenshots can't be sent back.", "", ["evidence"]);
  } else add("screenshots", "Screenshots", "warn", "Screenshot shrinking needs macOS sips; on this system Auto QA runs without screenshots.", "", ["evidence"]);

  if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN) add("apikey", "API key", "ok", "An Anthropic API key is set in your environment. QA Desk removes it for runs, so they use your claude.ai login.");
  return checks;
}

/** Is the site under test allowed, and does it answer? */
export async function targetCheck(url: string, targetOrigins: string[], { fetchImpl = fetch, timeoutMs = 5000 }: PreflightDeps = {}): Promise<PreflightCheck> {
  let origin: string | null = null;
  try {
    origin = new URL(url).origin;
  } catch {
    /* bad url */
  }
  if (!origin) return { id: "target", label: "Site under test", status: "fail", detail: `Not a URL: ${String(url).slice(0, 200)}`, fix: "", blocks: ["auto"] };
  if (!targetOrigins.includes(origin)) return { id: "target", label: "Site under test", status: "fail", detail: `${origin} isn't on the allowed list, so Auto QA won't open it.`, fix: "Add it to targetOrigins in auto-qa/config/allowed-urls.json, then run node auto-qa/scripts/sync-allowlist.mts and reload the extension.", blocks: ["auto"] };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { method: "GET", redirect: "manual", credentials: "omit", signal: ctrl.signal });
    return { id: "target", label: "Site under test", status: "ok", detail: `${origin} answers (HTTP ${r.status}).`, fix: "", blocks: [] };
  } catch (e) {
    return { id: "target", label: "Site under test", status: "fail", detail: `${origin} isn't answering${(e as Error | undefined)?.name === "AbortError" ? ` within ${timeoutMs / 1000}s` : ""}.`, fix: "Start the app for this environment (or check the URL), then run again.", blocks: ["auto"] };
  } finally {
    clearTimeout(t);
  }
}

/** All checks, with the machine checks cached for a minute. `blocked` lists what can't run: "auto" (Auto QA and
 * guided runs in Chrome), "code" (code checks), "evidence" (screenshots). */
export async function preflight({ targetUrl, targetOrigins = [], fresh = false, ...deps }: PreflightDeps & { targetUrl?: string | null; targetOrigins?: string[]; fresh?: boolean } = {}): Promise<PreflightResult> {
  if (fresh || !cache || Date.now() - cache.at > CACHE_MS) cache = { at: Date.now(), checks: machineChecks(deps) };
  const checks = [...cache.checks];
  if (targetUrl) checks.push(await targetCheck(targetUrl, targetOrigins, deps));
  const blocked = [...new Set(checks.filter((c) => c.status === "fail" || c.status === "warn").flatMap((c) => c.blocks))];
  return { ok: !checks.some((c) => c.status === "fail"), blocked, checks };
}
