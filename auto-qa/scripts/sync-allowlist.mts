#!/usr/bin/env node
// QAD-10: config/allowed-urls.json is the one list of allowed URLs. The helper reads it at run time; Chrome extensions
// can't read files outside their folder, so this writes the extension's copy (extension/allowlist.js) and the manifest's
// content-script matches from it. `--check` changes nothing and exits 1 if they're out of date (the tests run it).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG = path.join(ROOT, "config", "allowed-urls.json");
const LIST_JS = path.join(ROOT, "extension", "allowlist.js");
const MANIFEST = path.join(ROOT, "extension", "manifest.json");

export function expected() {
  const c: { pageOrigins: string[]; targetOrigins: string[]; artifactBridge?: { enabled?: boolean } } = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
  const origin = (o: string) => {
    const u = new URL(o);
    if (u.origin !== o) throw new Error(`Not a bare origin in allowed-urls.json: ${o}`);
    return o;
  };
  const pageOrigins = c.pageOrigins.map(origin), targetOrigins = c.targetOrigins.map(origin);
  const listJs = `// Generated from config/allowed-urls.json by scripts/sync-allowlist.mts. Don't edit: change the config and run it.
export const PAGE_ORIGINS = ${JSON.stringify(pageOrigins)};
export const TARGET_ORIGINS = ${JSON.stringify(targetOrigins)};
export const ARTIFACT_BRIDGE = ${c.artifactBridge?.enabled === true};
`;
  const manifest: { content_scripts: { matches: string[] }[] } = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  manifest.content_scripts[0].matches = pageOrigins.map((o) => `${o}/*`);
  return { listJs, manifestJson: JSON.stringify(manifest, null, 2) + "\n" };
}

export function check() {
  const want = expected(), drift: string[] = [];
  if (!fs.existsSync(LIST_JS) || fs.readFileSync(LIST_JS, "utf8") !== want.listJs) drift.push("extension/allowlist.js");
  if (fs.readFileSync(MANIFEST, "utf8") !== want.manifestJson) drift.push("extension/manifest.json");
  return drift;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    const drift = check();
    if (drift.length) {
      console.error(`Out of date with config/allowed-urls.json: ${drift.join(", ")}. Run node auto-qa/scripts/sync-allowlist.mts`);
      process.exit(1);
    }
    console.log("Extension allowlist matches config/allowed-urls.json.");
  } else {
    const want = expected();
    fs.writeFileSync(LIST_JS, want.listJs);
    fs.writeFileSync(MANIFEST, want.manifestJson);
    console.log("Wrote extension/allowlist.js and extension/manifest.json. Reload the extension in chrome://extensions.");
  }
}
