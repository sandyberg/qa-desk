// Read-only tracker backed by saved Atlassian MCP responses (data/snapshots/<PROJECT>.json).
// Lets QA Desk run before Jira OAuth is set up, and in tests.
import fs from "node:fs";
import path from "node:path";
import { normalizeIssue, PROJECT_KEY, ISSUE_KEY } from "./normalize.ts";
import type { JiraIssue } from "./normalize.ts";
import type { ConnectorStatus, Ticket, TrackerConnector } from "../../../web/core/types.ts";

export class SnapshotTracker implements TrackerConnector {
  name: string;
  dir: string;
  site: string | undefined;
  readOnly: boolean;

  constructor({ dir, site }: { dir: string; site?: string }) {
    this.name = "snapshot";
    this.dir = dir;
    this.site = site;
    this.readOnly = true;
  }

  #load(project: string): { issues: JiraIssue[]; takenAt: string | null } {
    if (!PROJECT_KEY.test(project)) throw new Error(`Bad project key: ${project}`);
    const file = path.join(this.dir, `${project}.json`);
    if (!fs.existsSync(file)) return { issues: [], takenAt: null };
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    return { issues: raw.data?.issues || [], takenAt: raw._snapshot?.takenAt || null };
  }

  async status(): Promise<ConnectorStatus> {
    return { connector: this.name, connected: true, readOnly: true, note: "Showing a saved snapshot of Jira. Run `npm run jira:login` to connect live." };
  }

  async listTickets(project: string): Promise<Ticket[]> {
    return this.#load(project).issues.map((i) => normalizeIssue(i, { site: this.site }));
  }

  async getTicket(key: string): Promise<Ticket | null> {
    if (!ISSUE_KEY.test(key)) throw new Error(`Bad issue key: ${key}`);
    const project = key.split("-")[0]!;
    const issue = this.#load(project).issues.find((i) => i.key === key);
    return issue ? normalizeIssue(issue, { site: this.site }) : null;
  }

  async addComment(): Promise<never> {
    throw new Error("The snapshot tracker is read-only. Connect Jira with `npm run jira:login`.");
  }

  async transition(): Promise<never> {
    throw new Error("The snapshot tracker is read-only. Connect Jira with `npm run jira:login`.");
  }
}
