import { test } from "node:test";
import assert from "node:assert/strict";
import { attentionFor } from "../web/core/attention.ts";
import type { AttentionInput } from "../web/core/attention.ts";

const ids = (t: AttentionInput) => attentionFor(t, { prod: "Prod" }).map((x) => x.id);
const on = { key: "promo", state: "on", text: "On" }, off = { key: "promo", state: "off", text: "Off" };
const part = { key: "promo", state: "partial", text: "On for 10% of users, off for everyone else" };

test("deploys unknown or no code: nothing to say", () => {
  assert.deepEqual(ids({ done: true, passed: false, deploy: null }), []);
  assert.deepEqual(ids({ done: true, passed: false, deploy: { state: "none" } }), []);
  assert.deepEqual(ids({ done: false, passed: false, deploy: { state: "off" } }), []);
});

test("shipped before QA passed it, and whether users can see it", () => {
  assert.deepEqual(ids({ done: false, passed: false, deploy: { state: "on" } }), ["shipped-untested"]);
  assert.deepEqual(ids({ done: false, passed: false, deploy: { state: "partly" } }), ["shipped-untested"]);
  assert.deepEqual(ids({ done: false, passed: false, deploy: { state: "on" }, flags: [part] }), ["live-untested", "shipped-untested"]);
  const [w] = attentionFor({ done: false, passed: false, deploy: { state: "on" }, flags: [part] }, { prod: "Prod" });
  assert.equal(w.why, "Its code is in Prod, where promo is on for 10% of users, but QA hasn't passed it.");
  // A dark launch: shipped untested, but the flag keeps users out.
  const r = attentionFor({ done: false, passed: false, deploy: { state: "on" }, flags: [off] }, { prod: "Prod" });
  assert.deepEqual(r.map((x) => x.id), ["shipped-untested", "waiting-flag"]);
  assert.match(r[0].why, /promo is off there, so users don't see it yet\.$/);
  // Closed without a pass is QAD-69's "Closed without a QA pass", not this.
  assert.deepEqual(ids({ done: true, passed: false, deploy: { state: "on" } }), []);
  assert.deepEqual(ids({ done: true, passed: false, deploy: { state: "on" }, flags: [on] }), ["live-untested"]);
});

test("closed, but not in production", () => {
  assert.deepEqual(ids({ done: true, passed: true, deploy: { state: "off" } }), ["closed-not-shipped"]);
  assert.equal(attentionFor({ done: true, passed: true, deploy: { state: "partly" } }, { prod: "Prod" })[0].why, "It's closed, but only some of its code is in Prod.");
});

test("shipped and passed, Jira not updated", () => {
  assert.deepEqual(ids({ done: false, passed: true, deploy: { state: "on" } }), ["jira-behind"]);
  assert.deepEqual(ids({ done: true, passed: true, deploy: { state: "on" } }), []);
});

test("waiting on a flag after release", () => {
  assert.deepEqual(ids({ done: true, passed: true, deploy: { state: "on" }, flags: [off] }), ["waiting-flag"]);
  assert.equal(attentionFor({ done: true, passed: true, deploy: { state: "on" }, flags: [off, { key: "b", state: "off", text: "Off" }] }, { prod: "Prod" })[0].why, "Its code is in Prod, but promo, b are off there, so users don't have it yet.");
  // Partly on counts as live, not waiting.
  assert.deepEqual(ids({ done: true, passed: true, deploy: { state: "on" }, flags: [part] }), []);
});

test("waiting in QA longer than the team's limit, even when deploys are unknown", () => {
  const t = { done: false, passed: false, inQa: true, qaSince: "2026-12-01T10:00:00Z", now: "2026-12-05T12:00:00Z", deploy: null };
  const [w] = attentionFor(t);
  assert.equal(w.id, "waiting-qa");
  assert.equal(w.why, "It has been in QA for 4 days (since 2026-12-01), and QA hasn't passed it.");
  assert.deepEqual(attentionFor({ ...t, waitDays: 5 }), []);
  assert.deepEqual(attentionFor({ ...t, passed: true }), []);
  assert.deepEqual(attentionFor({ ...t, inQa: false }), []);
  assert.deepEqual(attentionFor({ ...t, deploy: { state: "off" } }).map((x) => x.id), ["waiting-qa"]);
});
