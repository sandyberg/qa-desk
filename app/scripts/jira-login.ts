#!/usr/bin/env node
// One-time Jira sign-in for QA Desk's server (QAD-11).
//   npm run jira:login               open the Atlassian consent page in the browser, finish sign-in, test a call
//   npm run jira:login -- --print-url register + print the consent URL only (no browser, no sign-in)
//   npm run jira:login -- --check     use the saved sign-in and test a call
//   npm run jira:login -- --logout    forget QA Desk's saved Atlassian sign-in
import http from "node:http";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { FileOAuthProvider, OAUTH_FILE, CALLBACK_PORT } from "../server/connectors/tracker/oauth-store.ts";
import { ATLASSIAN_MCP_URL } from "../server/connectors/tracker/jira-mcp.ts";

const args = new Set(process.argv.slice(2));
const PRINT_ONLY = args.has("--print-url");

if (args.has("--logout")) {
  fs.rmSync(OAUTH_FILE, { force: true });
  console.log(`Removed ${OAUTH_FILE}`);
  process.exit(0);
}

async function tryConnect(provider: FileOAuthProvider): Promise<{ client: Client; transport: StreamableHTTPClientTransport }> {
  const transport = new StreamableHTTPClientTransport(new URL(ATLASSIAN_MCP_URL), { authProvider: provider });
  const client = new Client({ name: "qa-desk", version: "0.1.0" });
  await client.connect(transport);
  return { client, transport };
}

async function smokeTest(client: Client): Promise<void> {
  const tools = await client.listTools();
  console.log(`Connected. ${tools.tools.length} Atlassian MCP tools available.`);
  const res = await client.callTool({ name: "getAccessibleAtlassianResources", arguments: {} });
  const text = (res.content as { type: string; text?: string }[] | undefined)?.find((c) => c.type === "text")?.text || "";
  const sites = ((JSON.parse(text).data?.resources || []) as { url: string }[]).map((r) => r.url);
  console.log(`Sites: ${sites.join(", ") || "(none)"}`);
}

function waitForCallback(provider: FileOAuthProvider): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url!, `http://127.0.0.1:${CALLBACK_PORT}`);
      if (u.pathname !== "/oauth/callback") return res.writeHead(404).end();
      const code = u.searchParams.get("code");
      const state = u.searchParams.get("state");
      const err = u.searchParams.get("error");
      const expected = provider.expectedState();
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      if (err || !code || (expected && state !== expected)) {
        res.end("<h2>QA Desk: Jira sign-in failed.</h2><p>You can close this tab and check the terminal.</p>");
        server.close();
        return reject(new Error(err || (code ? "OAuth state mismatch" : "No code in callback")));
      }
      res.end("<h2>QA Desk is connected to Jira.</h2><p>You can close this tab.</p>");
      server.close();
      resolve(code);
    });
    server.listen(CALLBACK_PORT, "127.0.0.1");
    server.on("error", reject);
    setTimeout(() => {
      server.close();
      reject(new Error("Timed out waiting for the Atlassian sign-in (5 min)"));
    }, 5 * 60 * 1000).unref();
  });
}

const provider = new FileOAuthProvider({
  onRedirect: (url) => {
    if (PRINT_ONLY) return;
    console.log("Opening the Atlassian consent page in your browser…");
    spawn("/usr/bin/open", [url.toString()], { stdio: "ignore", detached: true }).unref();
  },
});

try {
  const { client } = await tryConnect(provider);
  console.log("Already signed in.");
  await smokeTest(client);
  await client.close();
  process.exit(0);
} catch (e) {
  if (!(e instanceof UnauthorizedError)) {
    console.error(`Could not reach the Atlassian MCP: ${(e as Error).message}`);
    process.exit(1);
  }
}

if (args.has("--check")) {
  console.error("Not signed in. Run `npm run jira:login`.");
  process.exit(1);
}

if (PRINT_ONLY) {
  console.log("Client registration OK. Consent URL (not opened):");
  console.log(provider.lastAuthorizationUrl?.toString());
  process.exit(0);
}

console.log(`Waiting for the sign-in to finish (callback on 127.0.0.1:${CALLBACK_PORT})…`);
const code = await waitForCallback(provider);
const transport = new StreamableHTTPClientTransport(new URL(ATLASSIAN_MCP_URL), { authProvider: provider });
await transport.finishAuth(code);
const { client } = await tryConnect(provider);
await smokeTest(client);
await client.close();
console.log(`Saved QA Desk's Atlassian sign-in to ${OAUTH_FILE} (only readable by you).`);
