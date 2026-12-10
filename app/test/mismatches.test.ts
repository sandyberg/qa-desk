import { test } from "node:test";
import assert from "node:assert/strict";
import { extractFacts, stripComments, templateMatchers, ticketMismatches } from "../server/features/mismatches.ts";
import type { CodeConnector, CodeLocation, Ticket } from "../web/core/types.ts";

test("extractFacts: quoted text, names, and $ amounts outside quotes", () => {
  assert.deepEqual(extractFacts('Shipping is $5.99 under **$50**; shows "Add $X more." for `SAVE10`'), [
    { kind: "text", value: "Add $X more." },
    { kind: "ident", value: "SAVE10" },
    { kind: "amount", value: "5.99" },
    { kind: "amount", value: "50" },
  ]);
});

test("stripComments drops JS and HTML comments but keeps URLs in strings", () => {
  const out = stripComments('// raised from 50\nconst x = 75; /* 50 */ const u = "http://a/b";\n<!-- 50 -->', "a.html");
  assert.ok(!out.includes("50"));
  assert.ok(out.includes("75") && out.includes("http://a/b"));
});

test("templateMatchers match runtime-built text", () => {
  const [m] = templateMatchers("return `Welcome back, ${acct.name}!`;");
  assert.ok(m.re.test("Welcome back, Tester!"));
  assert.ok(!m.re.test("Goodbye, Tester!"));
  assert.equal(templateMatchers("`${a}${b}`").length, 0); // all placeholders: too loose to use
});

function fakeCode(files: Record<string, string>) {
  return {
    locate: async () => ({ repos: [{ repo: "o/r", prs: [], files: Object.keys(files).map((filename) => ({ filename, status: "modified" })) }] }) as object as CodeLocation, // partial: what ticketMismatches reads
    readFile: async (repo: string, f: string) => files[f]!,
  };
}

test("ticketMismatches: missing amount is a mismatch, explained by a comment", async () => {
  const ticket = {
    key: "K-1",
    acceptanceCriteria: ["Free shipping at **$50** or more.", 'Shows "Your cart is empty."', "Looks nice."],
    comments: [{ author: "PM", created: "today", body: "Raising it to $75." }],
    links: { repos: [] },
  } as object as Ticket; // partial: what ticketMismatches reads
  const code = fakeCode({
    "src/cart.js": "// was 50\nexport const T = 75;\nconst e = 'Your cart is empty.';",
    "test/cart.test.js": "expect(T)",
  });
  const r = await ticketMismatches(ticket, { code });
  assert.deepEqual(r.criteria.map((c) => c.status), ["mismatch", "match", "unchecked"]);
  assert.equal(r.criteria[0].facts[0].explanation!.amountInCode, "75");
  assert.deepEqual(r.summary, { mismatches: 1, partial: 0, unchecked: 1 });
});

test("ticketMismatches: text only in tests is partial; no code at all is reported", async () => {
  const ticket = { key: "K-2", acceptanceCriteria: ["Shows $49.96"], comments: [], links: { repos: [] } } as object as Ticket; // partial: what ticketMismatches reads
  const r = await ticketMismatches(ticket, { code: fakeCode({ "src/a.js": "x", "test/a.test.mjs": "'$49.96'" }) });
  assert.equal(r.criteria[0].status, "partial");
  // No files, so readFile is never called.
  const none = await ticketMismatches(ticket, { code: { locate: async () => ({ repos: [] }) } as object as CodeConnector });
  assert.equal(none.hasCode, false);
});
