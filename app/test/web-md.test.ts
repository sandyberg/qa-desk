import { test } from "node:test";
import assert from "node:assert/strict";
import { esc, md } from "../web/core/md.ts";

test("esc escapes HTML", () => {
  assert.equal(esc(`<img src=x onerror="a">'`), "&lt;img src=x onerror=&quot;a&quot;&gt;&#39;");
});

test("md never passes raw HTML through", () => {
  const out = md('<script>alert(1)</script> **b** <img src=x onerror=alert(1)>');
  assert.ok(!out.includes("<script>"));
  assert.ok(!out.includes("<img"));
  assert.ok(out.includes("<strong>b</strong>"));
});

test("md links only http(s)", () => {
  assert.ok(!md("[x](javascript:alert(1))").includes("href"));
  assert.match(md("see https://github.com/a/b"), /href="https:\/\/github.com\/a\/b"/);
});

test("md lists and inline code", () => {
  assert.equal(md("1. a `c`\n2. b"), "<ol><li>a <code>c</code></li><li>b</li></ol>");
});
