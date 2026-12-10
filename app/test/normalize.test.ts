import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAcceptanceCriteria, parseLinks, normalizeIssue } from "../server/connectors/tracker/normalize.ts";
import { SnapshotTracker } from "../server/connectors/tracker/snapshot.ts";
import type { TrackerConnector } from "../web/core/types.ts";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("acceptance criteria: numbered list after the heading, blank lines between items", () => {
  const md = "Intro\n\n**Acceptance criteria**\n\n1. One\n2. Two\n\n3. Three\n\n**Code:** x";
  assert.deepEqual(parseAcceptanceCriteria(md), ["One", "Two", "Three"]);
});

test("acceptance criteria: none when there's no heading", () => {
  assert.deepEqual(parseAcceptanceCriteria("1. not criteria"), []);
});

test("links: repos, PRs and environments", () => {
  const l = parseLinks("**Code:** https://github.com/a/b (`x`)\n**Fix:** https://github.com/a/b/pull/7 (open)\n**Test env:** http://127.0.0.1:4180/cart.html · **Prod:** http://127.0.0.1:4181/cart.html");
  assert.deepEqual(l.repos, ["a/b"]);
  assert.deepEqual(l.prs, [{ repo: "a/b", number: 7 }]);
  assert.deepEqual(l.envs, { test: "http://127.0.0.1:4180/cart.html", prod: "http://127.0.0.1:4181/cart.html" });
});

test("normalizeIssue maps status categories and comments", () => {
  const t = normalizeIssue(
    { key: "KAN-9", fields: { summary: "S", status: { name: "In Review", statusCategory: { name: "In Progress" } }, issuetype: { name: "Story" }, comment: { comments: [{ id: "1", author: { displayName: "A" }, body: "hi", created: "now" }] } } },
    { site: "x.atlassian.net" },
  );
  assert.equal(t.statusCategory, "inprogress");
  assert.equal(t.url, "https://x.atlassian.net/browse/KAN-9");
  assert.deepEqual(t.comments, [{ id: "1", author: "A", created: "now", body: "hi" }]);
});

test("snapshot tracker reads the KAN demo snapshot", async () => {
  const tr: TrackerConnector = new SnapshotTracker({ dir: path.join(APP, "data/snapshots"), site: "qadesk.atlassian.net" });
  const list = await tr.listTickets("KAN");
  assert.deepEqual(list.map((t) => t.key), ["KAN-1", "KAN-2", "KAN-3", "KAN-4", "KAN-5", "KAN-6"]);
  const kan2 = (await tr.getTicket("KAN-2"))!;
  assert.equal(kan2.acceptanceCriteria.length, 5);
  assert.match(kan2.comments[0].body, /\$75/);
  await assert.rejects(tr.getTicket("KAN-2 OR 1=1"), /Bad issue key/);
  await assert.rejects(tr.addComment("KAN-2", "x"), /read-only/);
});

test("status history and when the ticket entered its current status", async () => {
  const { normalizeIssue, statusSince } = await import("../web/core/jira.ts");
  const t = normalizeIssue({ key: "K-1", fields: { status: { name: "In QA", statusCategory: { name: "In Progress" } } }, changelog: { histories: [
    { created: "2026-12-04T15:00", items: [{ field: "status", fromString: "In Progress", toString: "In QA" }] },
    { created: "2026-12-03T09:00", items: [{ field: "status", fromString: "In QA", toString: "In Progress" }, { field: "labels", toString: "x" }] },
    { created: "2026-12-02T09:00", items: [{ field: "status", fromString: "To Do", toString: "In QA" }] },
  ] } });
  assert.deepEqual(t.statusHistory.map((h) => h.to), ["In QA", "In Progress", "In QA"]);
  assert.deepEqual(statusSince(t, ["In QA"]), { since: "2026-12-04T15:00", entries: 2 });
  assert.deepEqual(statusSince({ status: "In QA" }, ["In QA"]), { since: null, entries: 0 });
});

test("subtasks and issue links become related tickets; only code-carrying links count for code", async () => {
  const { codeKeys } = await import("../web/core/jira.ts");
  const t = normalizeIssue({ key: "KAN-2", fields: { summary: "s", subtasks: [{ key: "KAN-8", fields: { summary: "Cart API", status: { name: "Done" } } }],
    issuelinks: [{ type: { inward: "is implemented by", outward: "implements" }, inwardIssue: { key: "KAN-9", fields: { summary: "Backend" } } },
      { type: { inward: "is blocked by", outward: "blocks" }, outwardIssue: { key: "KAN-3" } }] } });
  assert.deepEqual(t.related, [
    { key: "KAN-8", how: "subtask", summary: "Cart API", status: "Done" },
    { key: "KAN-9", how: "is implemented by", summary: "Backend", status: "" },
    { key: "KAN-3", how: "blocks", summary: "", status: "" },
  ]);
  assert.deepEqual(codeKeys(t), ["KAN-8", "KAN-9"]);
  assert.deepEqual(codeKeys(t, ["blocks"]), ["KAN-3"]);
  assert.deepEqual(normalizeIssue({ key: "KAN-1", fields: {} }).related, []);
});
