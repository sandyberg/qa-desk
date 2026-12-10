// QAD-10: pre-flight checks and the single allowlist source.
import { test } from "node:test";
import assert from "node:assert/strict";
import { machineChecks, targetCheck, preflight } from "../../auto-qa/helper/preflight.mts";
import { check as allowlistDrift } from "../../auto-qa/scripts/sync-allowlist.mts";
import type { PreflightDeps, RunOutput } from "../../auto-qa/helper/preflight.mts";
import type { PreflightCheck } from "../web/core/types.ts";

const ok = (out = "") => ({ ok: true, out, err: "", missing: false });
const missing = { ok: false, out: "", err: "", missing: true };
// A fake outside world: which commands answer how, and which files exist.
function world({ version = ok("2.1.337 (Claude Code)"), auth = ok(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", subscriptionType: "max", email: "someone@example.com" })), gh = ok(), files = ["/usr/bin/sips", "Chrome/NativeMessagingHosts/com.anthropic.claude_code_browser_extension.json"], env = {} }: { version?: RunOutput; auth?: RunOutput; gh?: RunOutput; files?: string[]; env?: NodeJS.ProcessEnv } = {}): PreflightDeps & { seen: { bin: string; args: string[]; env?: NodeJS.ProcessEnv }[] } {
  const seen: { bin: string; args: string[]; env?: NodeJS.ProcessEnv }[] = [];
  return {
    seen,
    platform: "darwin",
    env,
    run: (bin, args, opts) => {
      seen.push({ bin, args, env: opts?.env });
      if (bin === "claude" && args[0] === "--version") return version;
      if (bin === "claude" && args[0] === "auth") return auth;
      if (bin === "gh") return gh;
      return missing;
    },
    exists: (p) => files.some((f) => p.endsWith(f)),
  };
}
const byId = (checks: PreflightCheck[]) => Object.fromEntries(checks.map((c) => [c.id, c]));

test("everything in place: every check ok, nothing blocked", () => {
  const c = byId(machineChecks(world()));
  assert.deepEqual(Object.values(c).map((x) => x.status), ["ok", "ok", "ok", "ok", "ok"]);
  assert.equal(c.login.detail, "Signed in with a claude.ai account (max plan).");
});

test("the login check never returns the account's email", () => {
  const all = JSON.stringify(machineChecks(world()));
  assert.equal(all.includes("someone@example.com"), false);
});

test("Claude Code missing blocks Auto QA and says how to fix it", () => {
  const c = byId(machineChecks(world({ version: missing })));
  assert.equal(c.claude.status, "fail");
  assert.deepEqual(c.claude.blocks, ["auto"]);
  assert.match(c.claude!.fix!, /Install Claude Code/);
  assert.equal(c.login, undefined);
});

test("not signed in blocks Auto QA", () => {
  const c = byId(machineChecks(world({ auth: ok(JSON.stringify({ loggedIn: false })) })));
  assert.equal(c.login.status, "fail");
  assert.deepEqual(c.login.blocks, ["auto"]);
});

test("an API-key login blocks Auto QA: Claude in Chrome needs a claude.ai login", () => {
  const c = byId(machineChecks(world({ auth: ok(JSON.stringify({ loggedIn: true, authMethod: "api_key" })) })));
  assert.equal(c.login.status, "fail");
  assert.match(c.login.detail, /not a claude\.ai account/);
});

test("the login check runs with ANTHROPIC_API_KEY removed", () => {
  const w = world({ env: { ANTHROPIC_API_KEY: "sk-test", PATH: "/usr/bin" } });
  const c = byId(machineChecks(w));
  const authCall = w.seen.find((s) => s.args[0] === "auth");
  assert.equal("ANTHROPIC_API_KEY" in authCall!.env!, false);
  assert.equal(c.apikey.status, "ok");
});

test("Claude in Chrome not installed blocks Auto QA", () => {
  const c = byId(machineChecks(world({ files: ["/usr/bin/sips"] })));
  assert.equal(c.chrome.status, "fail");
  assert.deepEqual(c.chrome.blocks, ["auto"]);
});

test("gh missing or signed out only warns, and only blocks code checks", () => {
  for (const gh of [missing, { ok: false, out: "", err: "not logged in", missing: false }]) {
    const c = byId(machineChecks(world({ gh })));
    assert.equal(c.gh.status, "warn");
    assert.deepEqual(c.gh.blocks, ["code"]);
  }
});

test("a target that isn't on the list fails without being fetched", async () => {
  let fetched = false;
  const r = await targetCheck("https://evil.example/", ["http://127.0.0.1:4180"], { fetchImpl: (async () => { fetched = true; }) as unknown as PreflightDeps["fetchImpl"] /* never called */ });
  assert.equal(r.status, "fail");
  assert.equal(fetched, false);
  assert.match(r.fix!, /allowed-urls\.json/);
});

test("an allowed target that doesn't answer fails; one that answers passes", async () => {
  const down = await targetCheck("http://127.0.0.1:4180/cart.html", ["http://127.0.0.1:4180"], { fetchImpl: async () => { throw new TypeError("fetch failed"); } });
  assert.equal(down.status, "fail");
  assert.match(down.detail, /isn't answering/);
  const up = await targetCheck("http://127.0.0.1:4180/cart.html", ["http://127.0.0.1:4180"], { fetchImpl: async () => ({ status: 404 }) });
  assert.equal(up.status, "ok");
  assert.equal(up.detail, "http://127.0.0.1:4180 answers (HTTP 404).");
});

test("preflight sums up: ok is false on any fail, blocked lists what can't run", async () => {
  const r = await preflight({ ...world({ gh: missing }), fresh: true, targetUrl: "http://127.0.0.1:9/", targetOrigins: ["http://127.0.0.1:9"], fetchImpl: async () => { throw new Error("down"); } });
  assert.equal(r.ok, false);
  assert.deepEqual(r.blocked.sort(), ["auto", "code"]);
});

test("the extension's allowlist matches config/allowed-urls.json", () => {
  assert.deepEqual(allowlistDrift(), []);
});
