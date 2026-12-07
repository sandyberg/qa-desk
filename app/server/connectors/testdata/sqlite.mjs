// Test-data connector (QAD-45): read-only access to a test environment's database, so QA Desk can find accounts that
// fit a test case (find-test-accounts skill). SQLite here (built into Node); Postgres or an admin API can implement
// the same two calls. The connection is opened read-only, only one SELECT runs at a time, and secret columns come back
// hidden.
import { DatabaseSync } from "node:sqlite";
import { checkSelect } from "../../../web/core/select.js";

export { checkSelect };

export const SECRET_COL = /pass(word)?|hash|token|secret|salt|otp|api_?key|session/i;
export class SqliteTestData {
  constructor({ path }) { this.path = path; }
  #open() { return new DatabaseSync(this.path, { readOnly: true }); }

  /** Tables with their CREATE statement (its comments say what values mean) and row counts. */
  schema() {
    const db = this.#open();
    try {
      return db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
        .map((t) => ({ name: t.name, sql: t.sql, rows: db.prepare(`SELECT count(*) AS n FROM "${t.name.replace(/"/g, '""')}"`).get().n }));
    } finally { db.close(); }
  }

  /** Runs one read-only SELECT. Returns { columns, rows (arrays), truncated }, secret columns hidden. */
  query(sql, { limit = 50 } = {}) {
    const c = checkSelect(sql);
    if (!c.ok) throw new Error(c.why);
    const db = this.#open();
    try {
      const st = db.prepare(c.sql), rows = [];
      let columns = null, truncated = false;
      for (const r of st.iterate()) {
        if (rows.length === limit) { truncated = true; break; }
        columns ||= Object.keys(r);
        rows.push(columns.map((k) => (SECRET_COL.test(k) && r[k] != null ? "(hidden)" : r[k])));
      }
      if (!columns) columns = typeof st.columns === "function" ? st.columns().map((x) => x.name) : [];
      return { columns, rows, truncated };
    } finally { db.close(); }
  }
}
