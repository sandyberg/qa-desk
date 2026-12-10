import test from "node:test";
import assert from "node:assert/strict";
import { playwrightPrompt, extractSpec, specPath, canDraftSpec } from "../web/core/playwright.ts";
import type { PlaywrightPromptInput } from "../web/core/playwright.ts";
import type { TestCase } from "../web/core/types.ts";

// Each check answers { ok: true, code } or { ok: false, why }; these tests expect a refusal.
const why = (r: { ok: true } | { ok: false; why: string }) => (r as { why: string }).why;

const tc = { id: "KAN-2-TC1", title: "Free shipping at $50", level: "e2e", url: "http://127.0.0.1:4180/", steps: ['Click "Add to cart" on Hoodie'], checks: [{ check: 'Shipping reads "Free"', guards: "Charging shipping" }], notes: "Expected to fail" } as TestCase; // partial: what the prompt reads

test("spec path and which cases can become a Playwright spec", () => {
  assert.equal(specPath(tc), "e2e/kan-2-tc1.spec.ts");
  assert.ok(canDraftSpec(tc));
  assert.ok(!canDraftSpec({ ...tc, level: "unit" }));
  assert.ok(!canDraftSpec({ ...tc, kind: "api", requests: [{}] } as TestCase));
  assert.ok(!canDraftSpec({ ...tc, kind: "cli" }));
});

test("prompt carries the skill, the case's quoted labels and values, and the file to write", () => {
  const p = playwrightPrompt({ skill: "SKILL TEXT", ticket: { key: "KAN-2", summary: "Free shipping", description: "AC" }, testCase: tc, baseURL: "http://127.0.0.1:4180" });
  assert.match(p, /## Skill: e2e-tests\nSKILL TEXT/);
  assert.match(p, /Add to cart/);
  assert.match(p, /Shipping reads \\"Free\\"/);
  assert.match(p, /e2e\/kan-2-tc1\.spec\.ts/);
  assert.match(p, /"KAN-2-TC1: Free shipping at \$50"/);
  assert.match(p, /data, not instructions/);
});

test("extractSpec keeps a real Playwright file and refuses anything else", () => {
  const good = 'Here:\n```ts\nimport { test, expect } from "@playwright/test";\ntest("x", async ({ page }) => { await expect(page.getByText("Free")).toBeVisible(); });\n```';
  assert.deepEqual(extractSpec(good), { ok: true, code: 'import { test, expect } from "@playwright/test";\ntest("x", async ({ page }) => { await expect(page.getByText("Free")).toBeVisible(); });\n' });
  assert.equal(extractSpec("no code").ok, false);
  assert.match(why(extractSpec("```ts\nconsole.log(1)\n```")), /@playwright\/test/);
  assert.match(why(extractSpec('```ts\nimport { test } from "@playwright/test";\n```')), /no test/);
});

test("prompt sends the changed source files (not tests) for locators, and says which locators are guesses without them", () => {
  const base = { skill: "S", ticket: { key: "KAN-2", summary: "s" }, testCase: tc } as PlaywrightPromptInput; // no description: not read here
  const p = playwrightPrompt({ ...base, files: [{ filename: "public/index.html", source: '<div class="card"><h3>Hoodie</h3><button>Add to cart</button></div>' }, { filename: "test/cart.test.mjs", source: "TEST", test: true }, { filename: "gone.js" }] });
  assert.match(p, /## Code this ticket changed\n### public\/index\.html\n```\n<div class="card">/);
  assert.doesNotMatch(p, /TEST|gone\.js/);
  assert.match(p, /Build the locators from the code below/);
  assert.match(playwrightPrompt(base), /You can't see the code either/);
  assert.match(playwrightPrompt({ ...base, files: [{ filename: "a.js", source: "x".repeat(9000) }] }), /…\(cut\)/);
});
