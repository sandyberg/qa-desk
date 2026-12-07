// Feature-flag connector that reads GrowthBook-style SDK payloads from local files, one per
// environment ({ "features": { "<key>": { "defaultValue": ... } } }). Stands in for GrowthBook
// until a real account is connected; a real GrowthBook connector returns the same shapes.
import fs from "node:fs";
import path from "node:path";
import { flagTable } from "../../../web/core/flags.js";
export { flagKeysInCode, flagKeysInText } from "../../../web/core/flags.js";

export class GrowthBookStubFlags {
  /** @param {{ environments: Record<string, string>, baseDir: string }} opts  env name -> payload file */
  constructor({ environments = {}, baseDir = process.cwd() } = {}) {
    this.name = "growthbook-stub";
    this.environments = Object.fromEntries(Object.entries(environments).map(([env, file]) => [env, path.resolve(baseDir, file)]));
  }

  #payload(env) {
    try {
      return JSON.parse(fs.readFileSync(this.environments[env], "utf8")).features || {};
    } catch {
      return null;
    }
  }

  async status() {
    const missing = Object.keys(this.environments).filter((e) => !this.#payload(e));
    return { connector: this.name, connected: missing.length === 0, environments: Object.keys(this.environments), missing };
  }

  /** All flags with their value in each environment, and whether they differ. */
  async listFlags() {
    return flagTable(Object.fromEntries(Object.keys(this.environments).map((e) => [e, { features: this.#payload(e) || {} }])));
  }
}
