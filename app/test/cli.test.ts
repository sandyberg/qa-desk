// QAD-58: command-line cases.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isCli, checkCommand, argvFor, shellLine, cliTranscript, judgeCli } from "../web/core/cli.ts";
import type { CliResult, Commands } from "../web/core/cli.ts";

const commands: Commands = {
  "unit-tests": { repo: "sandyberg/qadesk-demo-app", argv: ["node", "--test"], args: { max: 3, pattern: "^test/[\\w.-]+\\.test\\.mjs$" } },
  "lint": { repo: "sandyberg/qadesk-demo-app", argv: ["npm", "run", "lint"] },
};

test("isCli needs kind cli and a command name", () => {
  assert.equal(isCli({ kind: "cli", command: { name: "unit-tests" } }), true);
  assert.equal(isCli({ kind: "cli" }), false);
  assert.equal(isCli({ kind: "api", command: { name: "x" } }), false);
});

test("checkCommand accepts allowed commands with fitting arguments", () => {
  assert.equal(checkCommand({ name: "unit-tests", args: ["test/cart.test.mjs"] }, commands), null);
  assert.equal(checkCommand({ name: "lint" }, commands), null);
  assert.equal(checkCommand({ name: "unit-tests", args: ["test/cart.test.mjs"], ref: "KAN-2-cart" }, commands), null);
});

test("checkCommand refuses what the tester didn't allow", () => {
  assert.match(checkCommand({ name: "rm-rf" }, commands)!, /isn't a command this computer allows/);
  assert.match(checkCommand({ name: "Unit Tests" }, commands)!, /lowercase/);
  assert.match(checkCommand({ name: "lint", args: ["src"] }, commands)!, /at most 0 arguments/);
  assert.match(checkCommand({ name: "unit-tests", args: ["--eval=process.exit()"] }, commands)!, /not allowed/);
  assert.match(checkCommand({ name: "unit-tests", args: ["test/a.test.mjs; rm -rf ~"] }, commands)!, /not allowed/);
  assert.match(checkCommand({ name: "unit-tests", args: ["test/../../etc/passwd"] }, commands)!, /not allowed/);
  assert.match(checkCommand({ name: "unit-tests", args: ["src/cart.js"] }, commands)!, /doesn't fit/);
  assert.match(checkCommand({ name: "unit-tests", ref: "main;reboot" }, commands)!, /ref must be/);
});

test("argvFor and shellLine", () => {
  const argv = argvFor(commands["unit-tests"]!, { name: "unit-tests", args: ["test/cart.test.mjs"] });
  assert.deepEqual(argv, ["node", "--test", "test/cart.test.mjs"]);
  assert.equal(shellLine(argv), "$ node --test test/cart.test.mjs");
  assert.equal(shellLine(["echo", "it's"]), "$ echo 'it'\\''s'");
});

test("cliTranscript shows where it ran, the output and the exit", () => {
  const t = cliTranscript({ argv: ["node", "--test"], repo: "o/r", ref: "main", output: "ok 1\n", exitCode: 0, ms: 1234 });
  assert.equal(t, "# in a fresh copy of o/r at main\n$ node --test\nok 1\n→ exit 0 (1.2 s)");
  assert.equal(cliTranscript({ argv: ["x"], repo: "o/r", error: "gh can't read o/r" } as Parameters<typeof cliTranscript>[0]) /* didn't run: no output or timing */, "# in a fresh copy of o/r\n$ x\n(didn't run: gh can't read o/r)");
});

test("judgeCli decides exit code and output rules", () => {
  const res = { exitCode: 1, output: "✖ shipping is free at exactly $50.00\nℹ fail 1" };
  assert.equal(judgeCli(undefined, res), null);
  assert.deepEqual(judgeCli({ exitCode: 0 }, res), { status: "fail", observed: "exit 1 (expected exit 0)" });
  assert.deepEqual(judgeCli({ outputContains: "ℹ fail 1" }, res), { status: "pass", observed: 'output contains "ℹ fail 1"' });
  assert.equal(judgeCli({ outputLacks: ["✖"] }, res)!.status, "fail");
  assert.deepEqual(judgeCli({ exitCode: 0 }, { error: "No answer" } as CliResult /* didn't run: no output */), { status: "fail", observed: "No answer" });
});
