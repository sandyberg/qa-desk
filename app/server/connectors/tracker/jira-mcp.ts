// Live Jira tracker: QA Desk's server acts as an MCP client of the Atlassian MCP
// (https://mcp.atlassian.com/v2/mcp) with OAuth. No API tokens.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { FileOAuthProvider, hasTokens, OAUTH_FILE } from "./oauth-store.ts";
import { normalizeIssue, ISSUE_FIELDS, PROJECT_KEY, ISSUE_KEY, recentJql } from "./normalize.ts";
import type { JiraIssue } from "./normalize.ts";
import type { ConnectorStatus, Ticket, TrackerConnector } from "../../../web/core/types.ts";

/** An Atlassian MCP tool's JSON answer: the parts QA Desk reads. Text that isn't JSON comes back as { text }. */
interface McpBody {
  data?: {
    issues?: JiraIssue[];
    isLast?: boolean;
    nextPageToken?: string;
    resources?: { url: string }[];
  };
  text?: string;
  [k: string]: unknown;
}

export const ATLASSIAN_MCP_URL = "https://mcp.atlassian.com/v2/mcp";

export class JiraMcpTracker implements TrackerConnector {
  name: string;
  site: string;
  cloudId: string;
  serverUrl: string;
  oauthFile: string;
  readOnly: boolean;
  client: Client | null;

  constructor({ site, cloudId, serverUrl = ATLASSIAN_MCP_URL, oauthFile = OAUTH_FILE }: { site: string; cloudId: string; serverUrl?: string; oauthFile?: string }) {
    this.name = "jira-mcp";
    this.site = site;
    this.cloudId = cloudId;
    this.serverUrl = serverUrl;
    this.oauthFile = oauthFile;
    this.readOnly = false;
    this.client = null;
  }

  static isAuthorized(oauthFile = OAUTH_FILE): boolean {
    return hasTokens(oauthFile);
  }

  async #connect(): Promise<Client> {
    if (this.client) return this.client;
    const authProvider = new FileOAuthProvider({
      file: this.oauthFile,
      onRedirect: () => {
        throw new Error("Jira sign-in needed: run `npm run jira:login` in app/.");
      },
    });
    const transport = new StreamableHTTPClientTransport(new URL(this.serverUrl), { authProvider });
    const client = new Client({ name: "qa-desk", version: "0.1.0" });
    await client.connect(transport);
    this.client = client;
    return client;
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpBody> {
    const client = await this.#connect();
    const res = await client.callTool({ name, arguments: args });
    const content = (res.content || []) as { type: string; text?: string }[];
    const text = content.filter((c) => c.type === "text").map((c) => c.text).join("");
    let body: McpBody;
    try {
      body = JSON.parse(text);
    } catch {
      body = { text };
    }
    if (res.isError) throw new Error(`${name} failed: ${text.slice(0, 500)}`);
    return body;
  }

  async status(): Promise<ConnectorStatus> {
    try {
      const r = await this.callTool("getAccessibleAtlassianResources", {});
      const sites = (r.data?.resources || []).map((x) => x.url);
      return { connector: this.name, connected: true, readOnly: false, sites };
    } catch (e) {
      return { connector: this.name, connected: false, error: (e as Error).message };
    }
  }

  async #search(jql: string): Promise<JiraIssue[]> {
    const issues: JiraIssue[] = [];
    let nextPageToken: string | undefined;
    do {
      const r = await this.callTool("searchJiraIssuesUsingJql", {
        cloudId: this.cloudId,
        jql,
        fields: ISSUE_FIELDS,
        view: "evidence",
        maxResults: 100,
        responseContentFormat: "markdown",
        ...(nextPageToken ? { nextPageToken } : {}),
      });
      issues.push(...(r.data?.issues || []));
      nextPageToken = r.data?.isLast ? undefined : r.data?.nextPageToken;
    } while (nextPageToken && issues.length < 1000);
    return issues;
  }

  async listTickets(project: string): Promise<Ticket[]> {
    if (!PROJECT_KEY.test(project)) throw new Error(`Bad project key: ${project}`);
    const issues = await this.#search(recentJql([project]));
    return issues.map((i) => normalizeIssue(i, { site: this.site }));
  }

  async getTicket(key: string): Promise<Ticket | null> {
    if (!ISSUE_KEY.test(key)) throw new Error(`Bad issue key: ${key}`);
    const [issue] = await this.#search(`key = ${key}`);
    return issue ? normalizeIssue(issue, { site: this.site }) : null;
  }

  async addComment(key: string, markdown: string): Promise<McpBody> {
    if (!ISSUE_KEY.test(key)) throw new Error(`Bad issue key: ${key}`);
    return this.callTool("addOrEditJiraIssueComment", { cloudId: this.cloudId, issueIdOrKey: key, commentBody: markdown });
  }

  async transition(key: string, transitionName: string): Promise<McpBody> {
    if (!ISSUE_KEY.test(key)) throw new Error(`Bad issue key: ${key}`);
    return this.callTool("transitionJiraIssue", { cloudId: this.cloudId, issueIdOrKey: key, transitionName });
  }

  async close(): Promise<void> {
    await this.client?.close();
    this.client = null;
  }
}
