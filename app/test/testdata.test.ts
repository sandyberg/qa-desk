import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SqliteTestData, checkSelect } from "../server/connectors/testdata/sqlite.ts";

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "qad-td-")), "t.db");
const db = new DatabaseSync(file);
db.exec(`CREATE TABLE accounts (id INTEGER PRIMARY KEY, email TEXT, password_hash TEXT, status TEXT -- active or locked
); INSERT INTO accounts (email, password_hash, status) VALUES ('a@x.test', 'scrypt:1:2', 'active'), ('b@x.test', 'scrypt:3:4', 'locked');`);
db.close();
const td = new SqliteTestData({ path: file });

// The reason a query was refused (undefined when it was allowed).
const why = (sql: string) => (checkSelect(sql) as { why: string }).why;

test("only one SELECT is allowed", () => {
  assert.equal(checkSelect("select 1;").ok, true);
  assert.equal(checkSelect("WITH a AS (SELECT 1) SELECT * FROM a").ok, true);
  assert.match(why("DELETE FROM accounts"), /Only SELECT/);
  assert.match(why("select 1; delete from accounts"), /One statement/);
  assert.match(why("select * from accounts where 1 or (select 1 from (insert into x values (1)))"), /Only reading/);
  assert.equal(checkSelect("select * from accounts where status = 'deleted'").ok, true); // words inside strings are data
});

test("schema lists tables with their CREATE text and row counts", () => {
  const s = td.schema();
  assert.equal(s.length, 1);
  assert.equal(s[0].name, "accounts");
  assert.equal(s[0].rows, 2);
  assert.match(s[0].sql, /active or locked/);
});

test("query hides secret columns, caps rows, and can't write", () => {
  const r = td.query("SELECT email, password_hash, status FROM accounts ORDER BY id");
  assert.deepEqual(r.columns, ["email", "password_hash", "status"]);
  assert.deepEqual(r.rows[0], ["a@x.test", "(hidden)", "active"]);
  assert.equal(td.query("SELECT * FROM accounts", { limit: 1 }).truncated, true);
  assert.deepEqual(td.query("SELECT * FROM accounts WHERE 0").rows, []);
  assert.throws(() => td.query("UPDATE accounts SET status = 'x'"), /Only SELECT/);
});
