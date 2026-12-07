// Builds the configured connectors. Adding a new tool = add a type here.
import path from "node:path";
import { SnapshotTracker } from "./tracker/snapshot.mjs";
import { JiraMcpTracker } from "./tracker/jira-mcp.mjs";
import { GithubGhCode } from "./code/github-gh.mjs";
import { GrowthBookStubFlags } from "./flags/growthbook-stub.mjs";

export function buildConnectors(config, appDir) {
  const t = config.tracker || {};
  let trackerType = t.type || "auto";
  if (trackerType === "auto") trackerType = JiraMcpTracker.isAuthorized() ? "jira-mcp" : "snapshot";
  const tracker =
    trackerType === "jira-mcp"
      ? new JiraMcpTracker({ site: t.site, cloudId: t.cloudId })
      : new SnapshotTracker({ dir: path.resolve(appDir, t.snapshotDir || "data/snapshots"), site: t.site });

  const c = config.code || {};
  if (c.type !== "github-gh") throw new Error(`Unknown code connector: ${c.type}`);
  const code = new GithubGhCode({ repos: c.repos, deploys: c.deploys });

  const f = config.flags || {};
  if (f.type !== "growthbook-stub") throw new Error(`Unknown flags connector: ${f.type}`);
  const flags = new GrowthBookStubFlags({ environments: f.environments, baseDir: appDir });

  return { tracker, code, flags, projects: t.projects || [] };
}
