import test from "node:test";
import assert from "node:assert/strict";
import { envResolver } from "../web/core/envs.ts";

const E = envResolver([{ id: "dev", label: "Dev" }, { id: "uat", label: "UAT", aliases: ["test", "qa"] }, { id: "prod", label: "Prod" }]);
test("resolves ticket, test and deployment names to one id", () => {
  assert.equal(E.id("Test env"), "uat");
  assert.equal(E.id("test"), "uat");
  assert.equal(E.id("UAT"), "uat");
  assert.equal(E.id("prod"), "prod");
  assert.equal(E.id("staging"), null);
  assert.deepEqual(E.rekey({ test: "u", prod: "p", other: "x" }), { uat: "u", prod: "p" });
  assert.equal(E.label("uat"), "UAT");
});
