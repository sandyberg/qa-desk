// Test results (manual guided runs and Auto QA runs), one file per ticket: data/runs/<KEY>.json, newest first.
import fs from "node:fs";
import path from "node:path";
import { ISSUE_KEY } from "../connectors/tracker/normalize.mjs";

const KEEP = 200;

export class RunStore {
  constructor({ dir }) {
    this.dir = dir;
  }

  #file(key) {
    if (!ISSUE_KEY.test(key)) throw new Error(`Bad issue key: ${key}`);
    return path.join(this.dir, `${key}.json`);
  }

  list(key) {
    try {
      return JSON.parse(fs.readFileSync(this.#file(key), "utf8"));
    } catch {
      return [];
    }
  }

  add(key, result) {
    const file = this.#file(key);
    const all = [result, ...this.list(key)].slice(0, KEEP);
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + "\n");
    fs.renameSync(tmp, file);
    return result;
  }
}
