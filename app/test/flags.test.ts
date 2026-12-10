import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { flagExposure, flagTable, flagText, flagState } from "../web/core/flags.ts";
import { GrowthBookStubFlags, flagKeysInCode, flagKeysInText } from "../server/connectors/flags/growthbook-stub.ts";
import { ticketFlags } from "../server/features/flags.ts";
import type { CodeLocation, Ticket } from "../web/core/types.ts";

function stub() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qadesk-flags-"));
  fs.writeFileSync(path.join(dir, "test.json"), JSON.stringify({ features: { a: { defaultValue: true }, b: { defaultValue: 1 } } }));
  fs.writeFileSync(path.join(dir, "prod.json"), JSON.stringify({ features: { a: { defaultValue: false }, b: { defaultValue: 1 } } }));
  return new GrowthBookStubFlags({ environments: { test: "test.json", prod: "prod.json" }, baseDir: dir });
}

test("listFlags marks differences between environments", async () => {
  const flags = await stub().listFlags();
  assert.deepEqual(flags, [
    { key: "a", values: { test: true, prod: false }, exposure: { test: { state: "on", text: "On" }, prod: { state: "off", text: "Off" } }, differs: true },
    { key: "b", values: { test: 1, prod: 1 }, exposure: { test: { state: "value", text: "1" }, prod: { state: "value", text: "1" } }, differs: false },
  ]);
});

test("flag keys found in code and ticket text", () => {
  assert.deepEqual(flagKeysInCode(`if (isOn("promo-codes")) {} getFeatureValue('x-y', 1)`), ["promo-codes", "x-y"]);
  assert.deepEqual(flagKeysInText("behind `promo-codes` and `notaflag`", ["promo-codes"]), ["promo-codes"]);
});

test("ticketFlags combines ticket mentions and code use", async () => {
  const code = {
    locate: async () => ({ repos: [{ repo: "o/r", prs: [{ number: 3, state: "OPEN", headRefName: "K-1-x" }], files: [{ filename: "a.js", status: "modified", viaPr: 3 }, { filename: "README.md", status: "modified" }] }] }) as CodeLocation, // partial: what ticketFlags reads
    readFile: async (repo: string, file: string, ref?: string) => (ref === "K-1-x" ? `isOn("a"); isOn("ghost")` : ""),
  };
  const ticket = { key: "K-1", description: "Uses `b`.", comments: [], links: { repos: [] } } as object as Ticket; // partial: what ticketFlags reads
  const r = await ticketFlags(ticket, { flags: stub(), code });
  assert.deepEqual(r.relevant.map((x) => x.key), ["a", "b", "ghost"]);
  assert.deepEqual(r.differences.map((x) => x.key), ["a", "ghost"]);
  assert.equal(r.relevant.find((x) => x.key === "a")!.usedIn[0].ref, "K-1-x");
  assert.equal(r.relevant.find((x) => x.key === "ghost")!.unknown, true);
});

test("flagExposure: default only, rollout, targeting, experiment, forced for everyone", () => {
  assert.deepEqual(flagExposure({ defaultValue: true }), { state: "on", text: "On" });
  assert.deepEqual(flagExposure(undefined), { state: "missing", text: "Not set up" });
  assert.deepEqual(flagExposure({ defaultValue: false, rules: [{ force: true, coverage: 0.1 }] }), { state: "partial", text: "On for 10% of users, off for everyone else" });
  assert.deepEqual(flagExposure({ defaultValue: false, rules: [{ condition: { role: "staff" }, force: true }] }), { state: "partial", text: "On for users where role is staff, off for everyone else" });
  assert.deepEqual(flagExposure({ defaultValue: true, rules: [{ condition: { country: { $in: ["CA", "MX"] } }, force: false }] }), { state: "partial", text: "Off for users where country is CA or MX, on for everyone else" });
  assert.deepEqual(flagExposure({ defaultValue: false, rules: [{ condition: { email: { $regex: "@acme.com$" } }, force: true, coverage: 0.5 }] }), { state: "partial", text: "On for 50% of users where email matches @acme.com$, off for everyone else" });
  assert.equal(flagExposure({ defaultValue: false, rules: [{ condition: { $or: [{ a: 1 }, { b: 2 }] }, force: true }] }).text, "On for some users (a targeting rule), off for everyone else");
  assert.deepEqual(flagExposure({ defaultValue: false, rules: [{ variations: [false, true], weights: [0.5, 0.5], coverage: 0.2 }] }), { state: "partial", text: "In an experiment for 20% of users, off for everyone else" });
  // A rule with no condition and full coverage applies to everyone; rules after it never run.
  assert.deepEqual(flagExposure({ defaultValue: false, rules: [{ force: true }, { force: false, coverage: 0.1 }] }), { state: "on", text: "On" });
  // A rule forcing what everyone already gets changes nothing.
  assert.deepEqual(flagExposure({ defaultValue: true, rules: [{ condition: { role: "staff" }, force: true }] }), { state: "on", text: "On" });
  assert.deepEqual(flagExposure({ defaultValue: false, rules: [{ force: true, coverage: 0.1, enabled: false }] }), { state: "off", text: "Off" });
});

test("a flag partly on in one environment and fully on in another differs", () => {
  const [f] = flagTable({ uat: { features: { x: { defaultValue: true } } }, prod: { features: { x: { defaultValue: false, rules: [{ force: true, coverage: 0.1 }] } } } });
  assert.equal(f.differs, true);
  assert.equal(flagState(f, "prod"), "partial");
  assert.equal(flagText(f, "prod"), "On for 10% of users, off for everyone else");
  // Rows saved before exposure existed still read.
  assert.equal(flagText({ values: { prod: false } }, "prod"), "Off");
  assert.equal(flagState({ values: { prod: true } }, "prod"), "on");
  assert.equal(flagText({ values: {} }, "prod"), "Unknown");
});
