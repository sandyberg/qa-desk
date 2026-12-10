import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRequest, curlFor, fetchArgs, getPath, judgeExpect, transcript, isApi } from "../web/core/api.ts";

test("checkRequest refuses bad methods, paths and secret headers", () => {
  assert.equal(checkRequest({ method: "GET", path: "/flags.json" }), null);
  assert.match(checkRequest({ method: "TRACE", path: "/" })!, /method/);
  assert.match(checkRequest({ method: "GET", path: "http://evil.example/" })!, /path/);
  assert.match(checkRequest({ method: "GET", path: "//evil.example/x" })!, /path/);
  assert.match(checkRequest({ method: "GET", path: "/a b" })!, /path/);
  assert.match(checkRequest({ method: "GET", path: "/", headers: { Authorization: "Bearer x" } })!, /no secrets/);
  assert.match(checkRequest({ method: "GET", path: "/", headers: { Cookie: "a=b" } })!, /no secrets/);
  assert.match(checkRequest({ method: "GET", path: "/", headers: { "X-A": "1\r\nX-B: 2" } })!, /bad header/);
});

test("curlFor quotes for the shell and adds a JSON content type", () => {
  assert.equal(curlFor("http://127.0.0.1:4181/", { method: "GET", path: "/flags.json" }), "curl -i 'http://127.0.0.1:4181/flags.json'");
  const c = curlFor("http://h", { method: "POST", path: "/api/cart", body: { note: "it's" } });
  assert.equal(c, `curl -i -X POST -H 'Content-Type: application/json' --data '{"note":"it'\\''s"}' 'http://h/api/cart'`);
  const [url, init] = fetchArgs("http://h/", { method: "POST", path: "/x", body: { a: 1 } });
  assert.equal(url, "http://h/x");
  assert.equal(init.body, '{"a":1}');
  assert.equal(init.redirect, "manual");
});

test("getPath reads dot paths with dashes and array indexes", () => {
  const o = { features: { "promo-codes": { defaultValue: false } }, items: [{ id: "mug" }] };
  assert.deepEqual(getPath(o, "features.promo-codes.defaultValue"), { found: true, value: false });
  assert.deepEqual(getPath(o, "items.0.id"), { found: true, value: "mug" });
  assert.deepEqual(getPath(o, "features.nope"), { found: false });
});

test("judgeExpect decides status, JSON values, headers and body text", () => {
  const res = [{ status: 200, headers: { "content-type": "application/json" }, body: '{"a":{"b":false}}', json: { a: { b: false } } }];
  assert.deepEqual(judgeExpect({ status: 200 }, res), { status: "pass", observed: "status 200" });
  assert.equal(judgeExpect({ status: 404 }, res)!.status, "fail");
  assert.equal(judgeExpect({ path: "a.b", equals: false }, res)!.status, "pass");
  const f = judgeExpect({ path: "a.b", equals: true }, res)!;
  assert.equal(f.status, "fail");
  assert.match(f.observed, /a\.b = false \(expected true\)/);
  assert.equal(judgeExpect({ path: "a.c", exists: false }, res)!.status, "pass");
  assert.equal(judgeExpect({ header: { name: "Content-Type", contains: "json" } }, res)!.status, "pass");
  assert.equal(judgeExpect({ bodyContains: '"b":true' }, res)!.status, "fail");
  assert.equal(judgeExpect(undefined, res), null);
  assert.equal(judgeExpect({ status: 200 }, [{ error: "No answer in 15 s" }])!.status, "fail");
  // A non-JSON body can't satisfy a path rule.
  assert.equal(judgeExpect({ path: "a", equals: 1 }, [{ status: 200, body: "<html>" }])!.status, "fail");
  // Picks the request it names.
  assert.match(judgeExpect({ request: 1, status: 201 }, [{ status: 201 }, { status: 200 }])!.observed, /^Request 1: status 201$/);
});

test("transcript shows curl and the answer, and isApi needs requests", () => {
  const t = transcript("http://h", [{ method: "GET", path: "/x" }], [{ status: 200, headers: { "content-type": "text/plain" }, body: "hi", ms: 3 }]);
  assert.equal(t, "$ curl -i 'http://h/x'\n→ 200  text/plain  (3 ms)\nhi");
  assert.equal(isApi({ kind: "api", requests: [] }), false);
  assert.equal(isApi({ kind: "api", requests: [{ method: "GET", path: "/" }] }), true);
});
