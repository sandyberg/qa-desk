// A read-only query check shared by the page (before it asks the helper) and the test-data connectors.
const WRITE_WORDS = /\b(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum|reindex|begin|commit)\b/i;

/** One SELECT (or WITH … SELECT), no second statement. Returns { ok, sql } or { ok: false, why }. */
export function checkSelect(sql: unknown): { ok: true; sql: string } | { ok: false; why: string } {
  const s = String(sql || "").trim().replace(/;\s*$/, "");
  if (!s) return { ok: false, why: "Empty query." };
  if (s.length > 4000) return { ok: false, why: "Query too long." };
  if (s.includes(";")) return { ok: false, why: "One statement at a time." };
  if (!/^(select|with)\b/i.test(s)) return { ok: false, why: "Only SELECT queries are allowed." };
  if (WRITE_WORDS.test(s.replace(/'(?:[^']|'')*'/g, "''"))) return { ok: false, why: "Only reading is allowed." };
  return { ok: true, sql: s };
}
