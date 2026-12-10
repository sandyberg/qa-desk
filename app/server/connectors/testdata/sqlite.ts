// Test-data connector (QAD-45): read-only access to a test environment's database, so QA Desk can find accounts that
// fit a test case (find-test-accounts skill). SQLite here (built into Node); Postgres or an admin API can implement
// the same two calls. The connection is opened read-only, only one SELECT runs at a time, and secret columns come back
// hidden.
import { DatabaseSync } from "node:sqlite";
import { checkSelect } from "../../../web/core/select.ts";

export { checkSelect };
import type { QueryResult, TestDataConnector, TestDataTable } from "../../../web/core/types.ts";

export const SECRET_COL = /pass(word)?|hash|token|secret|salt|otp|api_?key|session/i;
export class SqliteTestData implements TestDataConnector {
  path: string;
  constructor({ path }: { path: string }) { this.path = path; }
  #open(): DatabaseSync { return new DatabaseSync(this.path, { readOnly: true }); }

  /** Tables with their CREATE statement (its comments say what values mean) and row counts. */
  schema(): TestDataTable[] {
    const db = this.#open();
    try {
      return db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
        .map((row) => { const t = row as { name: string; sql: string }; return { name: t.name, sql: t.sql, rows: (db.prepare(`SELECT count(*) AS n FROM "${t.name.replace(/"/g, '""')}"`).get() as { n: number }).n }; });
    } finally { db.close(); }
  }

  /** Runs one read-only SELECT. Returns { columns, rows (arrays), truncated }, secret columns hidden. */
  query(sql: string, { limit = 50 }: { limit?: number } = {}): QueryResult {
    const c = checkSelect(sql);
    if (!c.ok) throw new Error(c.why);
    const db = this.#open();
    try {
      const st = db.prepare(c.sql), rows: unknown[][] = [];
      let columns: string[] | null = null, truncated = false;
      for (const r of st.iterate()) {
        if (rows.length === limit) { truncated = true; break; }
        columns ||= Object.keys(r as object);
        const rec = r as Record<string, unknown>;
        rows.push(columns.map((k) => (SECRET_COL.test(k) && rec[k] != null ? "(hidden)" : rec[k])));
      }
      if (!columns) columns = typeof st.columns === "function" ? st.columns().map((x) => x.name) : [];
      return { columns, rows, truncated };
    } finally { db.close(); }
  }
}
