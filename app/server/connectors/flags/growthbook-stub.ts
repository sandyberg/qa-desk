// Feature-flag connector that reads GrowthBook-style SDK payloads from local files, one per
// environment ({ "features": { "<key>": { "defaultValue": ... } } }). Stands in for GrowthBook
// until a real account is connected; a real GrowthBook connector returns the same shapes.
import fs from "node:fs";
import path from "node:path";
import { flagTable } from "../../../web/core/flags.ts";
export { flagKeysInCode, flagKeysInText } from "../../../web/core/flags.ts";
import type { ConnectorStatus, FlagFeature, FlagRow, FlagsConnector } from "../../../web/core/types.ts";

export class GrowthBookStubFlags implements FlagsConnector {
  name: string;
  /** env name -> payload file */
  environments: Record<string, string>;

  constructor({ environments = {}, baseDir = process.cwd() }: { environments?: Record<string, string>; baseDir?: string } = {}) {
    this.name = "growthbook-stub";
    this.environments = Object.fromEntries(Object.entries(environments).map(([env, file]) => [env, path.resolve(baseDir, file)]));
  }

  #payload(env: string): Record<string, FlagFeature> | null {
    try {
      return JSON.parse(fs.readFileSync(this.environments[env]!, "utf8")).features || {};
    } catch {
      return null;
    }
  }

  async status(): Promise<ConnectorStatus> {
    const missing = Object.keys(this.environments).filter((e) => !this.#payload(e));
    return { connector: this.name, connected: missing.length === 0, environments: Object.keys(this.environments), missing };
  }

  /** All flags with their value in each environment, and whether they differ. */
  async listFlags(): Promise<FlagRow[]> {
    return flagTable(Object.fromEntries(Object.keys(this.environments).map((e) => [e, { features: this.#payload(e) || {} }])));
  }
}
