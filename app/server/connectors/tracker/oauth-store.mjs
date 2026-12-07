// OAuth client provider for the Atlassian MCP, used by QA Desk's own server.
// Stores QA Desk's Atlassian OAuth client + tokens in ~/.qa-desk/atlassian-oauth.json (0600).
// This is QA Desk's Atlassian sign-in. It never touches Claude credentials.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

export const OAUTH_FILE = path.join(os.homedir(), ".qa-desk", "atlassian-oauth.json");
export const CALLBACK_PORT = 4190;
export const REDIRECT_URL = `http://127.0.0.1:${CALLBACK_PORT}/oauth/callback`;

function readStore(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

function writeStore(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function hasTokens(file = OAUTH_FILE) {
  return Boolean(readStore(file).tokens?.access_token);
}

export class FileOAuthProvider {
  /** @param {{ file?: string, onRedirect?: (url: URL) => void }} opts */
  constructor({ file = OAUTH_FILE, onRedirect } = {}) {
    this.file = file;
    this.onRedirect = onRedirect;
    this.lastAuthorizationUrl = null;
  }

  #get(k) {
    return readStore(this.file)[k];
  }
  #set(k, v) {
    const s = readStore(this.file);
    if (v === undefined) delete s[k];
    else s[k] = v;
    writeStore(this.file, s);
  }

  get redirectUrl() {
    return REDIRECT_URL;
  }

  get clientMetadata() {
    return {
      client_name: "QA Desk (local)",
      redirect_uris: [REDIRECT_URL],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }

  state() {
    const s = crypto.randomBytes(16).toString("hex");
    this.#set("pendingState", s);
    return s;
  }
  expectedState() {
    return this.#get("pendingState");
  }

  clientInformation() {
    return this.#get("clientInformation");
  }
  saveClientInformation(info) {
    this.#set("clientInformation", info);
  }
  tokens() {
    return this.#get("tokens");
  }
  saveTokens(tokens) {
    this.#set("tokens", tokens);
  }
  saveCodeVerifier(v) {
    this.#set("codeVerifier", v);
  }
  codeVerifier() {
    const v = this.#get("codeVerifier");
    if (!v) throw new Error("No PKCE code verifier saved");
    return v;
  }
  saveDiscoveryState(s) {
    this.#set("discoveryState", s);
  }
  discoveryState() {
    return this.#get("discoveryState");
  }
  invalidateCredentials(scope) {
    const s = readStore(this.file);
    if (scope === "all" || scope === "client") delete s.clientInformation;
    if (scope === "all" || scope === "tokens") delete s.tokens;
    if (scope === "all" || scope === "verifier") delete s.codeVerifier;
    if (scope === "all" || scope === "discovery") delete s.discoveryState;
    writeStore(this.file, s);
  }
  redirectToAuthorization(url) {
    this.lastAuthorizationUrl = url;
    if (this.onRedirect) this.onRedirect(url);
  }
}
