// Runs a one-shot, tool-less Claude Code job on the user's own claude.ai login and returns
// schema-checked JSON. No API key: ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN are cleared,
// no built-in tools (--tools ""), no MCP servers (--strict-mcp-config), nothing saved.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function makeClaudeRunner({ bin = process.env.QADESK_CLAUDE_BIN || "claude", timeoutMs = 5 * 60 * 1000 } = {}) {
  /** @returns {Promise<{ output: object, costUsd?: number, durationMs?: number }>} */
  return function runClaude({ prompt, schema, systemPrompt }) {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "qadesk-claude-"));
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY;
    delete env.ANTHROPIC_AUTH_TOKEN;
    const args = [
      "-p",
      prompt,
      "--tools",
      "",
      "--strict-mcp-config",
      "--no-session-persistence",
      "--output-format",
      "json",
      "--json-schema",
      JSON.stringify(schema),
    ];
    if (systemPrompt) args.push("--append-system-prompt", systemPrompt);

    return new Promise((resolve, reject) => {
      const child = spawn(bin, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      let err = "";
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        reject(new Error(`Claude Code took longer than ${timeoutMs / 1000}s`));
      }, timeoutMs);
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (err += d));
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(new Error(`Could not start Claude Code (${bin}): ${e.message}`));
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        fs.rm(cwd, { recursive: true, force: true }, () => {});
        let res;
        try {
          res = JSON.parse(out);
        } catch {
          return reject(new Error(`Claude Code returned no result (exit ${code}). ${err.trim().slice(0, 500)}`));
        }
        if (res.is_error || !res.structured_output) {
          return reject(new Error(`Claude Code: ${String(res.result || res.subtype || "error").slice(0, 500)}`));
        }
        resolve({ output: res.structured_output, costUsd: res.total_cost_usd, durationMs: res.duration_ms });
      });
    });
  };
}
