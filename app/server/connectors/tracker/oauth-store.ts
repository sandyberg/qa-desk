// OAuth client provider for the Atlassian MCP, used by QA Desk's own server.
// Stores QA Desk's Atlassian OAuth client + tokens in ~/.qa-desk/atlassian-oauth.json (0600).
// This is QA Desk's Atlassian sign-in. It never touches Claude credentials.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import type { OAuthClientProvider, OAuthDiscoveryState } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";

/** What ~/.qa-desk/atlassian-oauth.json holds. */
interface OAuthStore {
  clientInformation?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  codeVerifier?: string;
  discoveryState?: OAuthDiscoveryState;
  pendingState?: string;
}
type CredentialScope = "all" | "client" | "tokens" | "verifier" | "discovery";

export const OAUTH_FILE = path.join(os.homedir(), ".qa-desk", "atlassian-oauth.json");
export const CALLBACK_PORT = 4190;
export const REDIRECT_URL = `http://127.0.0.1:${CALLBACK_PORT}/oauth/callback`;

function readStore(file: string): OAuthStore {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

function writeStore(file: string, data: OAuthStore): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function hasTokens(file = OAUTH_FILE): boolean {
  return Boolean(readStore(file).tokens?.access_token);
}

export class FileOAuthProvider implements OAuthClientProvider {
  file: string;
  onRedirect: ((url: URL) => void) | undefined;
  lastAuthorizationUrl: URL | null;

  constructor({ file = OAUTH_FILE, onRedirect }: { file?: string; onRedirect?: (url: URL) => void } = {}) {
    this.file = file;
    this.onRedirect = onRedirect;
    this.lastAuthorizationUrl = null;
  }

  #get<K extends keyof OAuthStore>(k: K): OAuthStore[K] {
    return readStore(this.file)[k];
  }
  #set<K extends keyof OAuthStore>(k: K, v: OAuthStore[K]): void {
    const s = readStore(this.file);
    if (v === undefined) delete s[k];
    else s[k] = v;
    writeStore(this.file, s);
  }

  get redirectUrl(): string {
    return REDIRECT_URL;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "QA Desk (local)",
      redirect_uris: [REDIRECT_URL],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }

  state(): string {
    const s = crypto.randomBytes(16).toString("hex");
    this.#set("pendingState", s);
    return s;
  }
  expectedState(): string | undefined {
    return this.#get("pendingState");
  }

  clientInformation(): OAuthClientInformationMixed | undefined {
    return this.#get("clientInformation");
  }
  saveClientInformation(info: OAuthClientInformationMixed): void {
    this.#set("clientInformation", info);
  }
  tokens(): OAuthTokens | undefined {
    return this.#get("tokens");
  }
  saveTokens(tokens: OAuthTokens): void {
    this.#set("tokens", tokens);
  }
  saveCodeVerifier(v: string): void {
    this.#set("codeVerifier", v);
  }
  codeVerifier(): string {
    const v = this.#get("codeVerifier");
    if (!v) throw new Error("No PKCE code verifier saved");
    return v;
  }
  saveDiscoveryState(s: OAuthDiscoveryState): void {
    this.#set("discoveryState", s);
  }
  discoveryState(): OAuthDiscoveryState | undefined {
    return this.#get("discoveryState");
  }
  invalidateCredentials(scope: CredentialScope): void {
    const s = readStore(this.file);
    if (scope === "all" || scope === "client") delete s.clientInformation;
    if (scope === "all" || scope === "tokens") delete s.tokens;
    if (scope === "all" || scope === "verifier") delete s.codeVerifier;
    if (scope === "all" || scope === "discovery") delete s.discoveryState;
    writeStore(this.file, s);
  }
  redirectToAuthorization(url: URL): void {
    this.lastAuthorizationUrl = url;
    if (this.onRedirect) this.onRedirect(url);
  }
}
