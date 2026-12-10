// Builds the configured connectors. Adding a new tool = add a type here.
import path from "node:path";
import { SnapshotTracker } from "./tracker/snapshot.ts";
import { JiraMcpTracker } from "./tracker/jira-mcp.ts";
import { GithubGhCode } from "./code/github-gh.ts";
import { GrowthBookStubFlags } from "./flags/growthbook-stub.ts";
import type { Connectors, QaDeskConfig } from "../../web/core/types.ts";

export function buildConnectors(config: QaDeskConfig, appDir: string): Connectors {
  const t: Partial<QaDeskConfig["tracker"]> = config.tracker || {};
  let trackerType: string = t.type || "auto";
  if (trackerType === "auto") trackerType = JiraMcpTracker.isAuthorized() ? "jira-mcp" : "snapshot";
  const tracker =
    trackerType === "jira-mcp"
      ? new JiraMcpTracker({ site: t.site!, cloudId: t.cloudId! })
      : new SnapshotTracker({ dir: path.resolve(appDir, t.snapshotDir || "data/snapshots"), site: t.site });

  const c: Partial<QaDeskConfig["code"]> = config.code || {};
  if (c.type !== "github-gh") throw new Error(`Unknown code connector: ${c.type}`);
  const code = new GithubGhCode({ repos: c.repos, deploys: c.deploys });

  const f: Partial<QaDeskConfig["flags"]> = config.flags || {};
  if (f.type !== "growthbook-stub") throw new Error(`Unknown flags connector: ${f.type}`);
  const flags = new GrowthBookStubFlags({ environments: f.environments, baseDir: appDir });

  return { tracker, code, flags, projects: t.projects || [] };
}
