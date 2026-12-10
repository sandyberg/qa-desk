import { test } from "node:test";
import assert from "node:assert/strict";
import { smokeChecklist, smokeText } from "../web/core/smoke.ts";
import type { SmokeCase } from "../web/core/smoke.ts";

// steps: only their count matters here.
const C = (id: string, covers: number[], o: object = {}) => ({ id, title: id, covers, automation: "auto-qa", account: "guest", steps: [1], ...o }) as object as SmokeCase;

test("after the deploy: the fewest cases covering the most criteria, at most 2, CLI cases left out", () => {
  const r = smokeChecklist([{ key: "K-2", cases: [C("a", [1]), C("b", [1, 2, 3, 4]), C("c", [2, 4]), C("d", [5]), C("cli", [1, 2, 3, 4, 5], { kind: "cli" })] }]);
  assert.deepEqual(r.afterDeploy.map((i) => i.caseId), ["b", "d"]);
  assert.equal(r.afterDeploy[0].why, "covers criteria 1, 2, 3, 4");
  assert.deepEqual(r.flags, []);
});

test("a flag off in production: check it stays hidden now, run the flag-on cases once it's turned on", () => {
  const r = smokeChecklist([{ key: "K-4", flags: [{ key: "promo", prod: "off" }], cases: [C("on", [1, 2], { flags: { promo: true } }), C("off", [5], { flags: { promo: false } }), C("plain", [3])] }]);
  assert.deepEqual(r.afterDeploy.map((i) => i.caseId), ["plain", "off"]);
  assert.match(r.afterDeploy[1].why, /promo is off in production/);
  assert.deepEqual(r.flags.map((f) => [f.key, f.items.map((i) => i.caseId)]), [["promo", ["on"]]]);
});

test("a partly-on flag can't prove the feature is hidden; with no flag-on case, re-run the picks after it's on", () => {
  const r = smokeChecklist([{ key: "K-4", flags: [{ key: "promo", prod: "partial" }], cases: [C("off", [5], { flags: { promo: false } }), C("plain", [1])] }]);
  assert.deepEqual(r.afterDeploy.map((i) => i.caseId), ["plain"]);
  assert.deepEqual(r.flags[0].items.map((i) => [i.caseId, i.why]), [["plain", "again, now that users get it"]]);
});

test("tickets without cases are listed to check by hand, and the text is ready to paste", () => {
  const r = smokeChecklist([{ key: "K-3", cases: [] }, { key: "K-1", cases: [C("x", [1])] }]);
  assert.deepEqual(r.uncovered, ["K-3"]);
  const t = smokeText(r, { release: "the next release", prod: "Prod", caseName: (id) => `Case ${id}` });
  assert.equal(t, "Smoke checklist for the next release\nAccount for every case: guest\n\nRight after the deploy to Prod:\n[ ] K-1 Case x: x\n\nNo cases yet: K-3. Check these by hand.");
});
