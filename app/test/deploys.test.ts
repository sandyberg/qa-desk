import test from "node:test";
import assert from "node:assert/strict";
import { ticketRefs, deployStatus } from "../web/core/deploys.ts";
import type { CodeLocation, DeploysByRepo } from "../web/core/types.ts";

// Fixtures carry only what deploys reads (no `found`, commit messages or deploy urls).
const loc = (x: object) => x as CodeLocation;

const located = loc({ repos: [{ repo: "o/r", commits: [{ sha: "aaa1111", merge: false }, { sha: "mmm", merge: true }], prs: [{ number: 1, state: "OPEN", headRefName: "KAN-6-fix" }, { number: 2, state: "MERGED", headRefName: "x" }] }] });
const deploys = { "o/r": { test: { sha: "t".repeat(7), createdAt: "2026-12-04" }, prod: { sha: "p".repeat(7), createdAt: "2026-12-01" } } } as object as DeploysByRepo;

test("ticketRefs takes non-merge commits and open PR branches", () => {
  assert.deepEqual(ticketRefs(located).map((r) => r.ref), ["aaa1111", "KAN-6-fix"]);
});

test("deployStatus: on, partly, off and none", async () => {
  const inc = async (repo: string, ref: string, sha: string) => sha.startsWith("t") || (sha.startsWith("p") && ref === "aaa1111");
  const s = await deployStatus(located, deploys, inc);
  assert.equal(s.test.state, "on");
  assert.equal(s.prod.state, "partly");
  const none = await deployStatus(loc({ repos: [] }), deploys, inc);
  assert.equal(none.test.state, "none");
  const off = await deployStatus(located, deploys, async () => false);
  assert.equal(off.prod.state, "off");
});

test("deployStatus keeps only configured environments", async () => {
  const s = await deployStatus(located, deploys, async () => true, ["prod"]);
  assert.deepEqual(Object.keys(s), ["prod"]);
});

test("deployStatus says which prod deploy first carried the ticket (its release)", async () => {
  const dep = { "o/r": { prod: { sha: "p3", createdAt: "2026-12-03", history: [{ sha: "p3", createdAt: "2026-12-03" }, { sha: "p2", createdAt: "2026-12-02" }, { sha: "p1", createdAt: "2026-12-01" }] } } } as object as DeploysByRepo;
  const inc = async (repo: string, ref: string, sha: string) => sha !== "p1"; // the ticket's code arrived with p2
  const s = await deployStatus(located, dep, inc, null, { releaseEnv: "prod" });
  assert.equal(s.prod.state, "on");
  assert.deepEqual(s.prod.released, { repo: "o/r", sha: "p2", createdAt: "2026-12-02", url: null });
  // No history that far back: unknown, not a guess.
  const s2 = await deployStatus(located, { "o/r": { prod: { sha: "p3", createdAt: "x", history: [] } } } as object as DeploysByRepo, async () => true, null, { releaseEnv: "prod" });
  assert.equal(s2.prod.released, null);
});

test("a repo that couldn't be read gives unknown deploys, not 'no code yet'", async () => {
  const s = await deployStatus(loc({ repos: [{ repo: "o/r", error: "HTTP 502" }] }), deploys, async () => true);
  assert.deepEqual(s, {});
});

test("deploys from release tags: newest matching tag per environment, with history", async () => {
  const { deploysFromTags } = await import("../web/core/deploys.ts");
  const tags = [
    { name: "v1.3", sha: "aaa", date: "2026-11-20T10:00:00Z" },
    { name: "v1.4", sha: "bbb", date: "2026-12-04T10:00:00Z" },
    { name: "uat-2026-12-05", sha: "ccc", date: "2026-12-05T10:00:00Z" },
    { name: "v1.4.rc1", sha: "ddd", date: "2026-12-03T10:00:00Z" },
    { name: "nodate", sha: "eee" },
  ];
  const d = deploysFromTags(tags, { prod: "v*", uat: "uat-*", dev: "dev-*" });
  assert.equal(d.prod.sha, "bbb");
  assert.equal(d.prod.ref, "v1.4");
  assert.deepEqual(d.prod.history!.map((h) => h.ref), ["v1.4", "v1.4.rc1", "v1.3"]);
  assert.equal(d.uat.sha, "ccc");
  assert.equal(d.dev, undefined);
  // A dot in the glob is literal, not "any character".
  assert.deepEqual(Object.keys(deploysFromTags([{ name: "v1x4", sha: "x", date: "2026-01-01" }], { prod: "v1.4" })), []);
});

test("the gh connector reads release tags as deploys (annotated and lightweight)", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const { GithubGhCode } = await import("../server/connectors/code/github-gh.ts");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fakegh-"));
  const gh = path.join(dir, "gh");
  const out = { data: { repository: { refs: { nodes: [
    { name: "v1.4", target: { __typename: "Tag", target: { oid: "bbb", committedDate: "2026-12-04T10:00:00Z" } } },
    { name: "v1.3", target: { __typename: "Commit", oid: "aaa", committedDate: "2026-11-20T10:00:00Z" } },
  ] } } } };
  fs.writeFileSync(gh, `#!/bin/sh\ncat <<'J'\n${JSON.stringify(out)}\nJ\n`, { mode: 0o755 });
  const code = new GithubGhCode({ gh, deploys: { source: "tags", tags: { prod: "v*" } } });
  const d = await code.deployments("o/r");
  assert.equal(d.prod.sha, "bbb");
  assert.deepEqual(d.prod.history!.map((h) => h.sha), ["bbb", "aaa"]);
});

test("locate finds a ticket's code through linked tickets and marks what came via them", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const { GithubGhCode } = await import("../server/connectors/code/github-gh.ts");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fakegh-"));
  const gh = path.join(dir, "gh");
  const commits = [{ sha: "a".repeat(40), message: "KAN-2: cart page", date: "d", author: "x", url: "u" }, { sha: "b".repeat(40), message: "KAN-8 cart API", date: "d", author: "x", url: "u" }, { sha: "c".repeat(40), message: "KAN-3 other", date: "d", author: "x", url: "u" }];
  const script = `#!/bin/sh
case "$*" in
  *"/commits?per_page"*) printf '%s\\n' ${commits.map((c) => `'${JSON.stringify(c)}'`).join(" ")} ;;
  *"pr list"*) echo '[{"number":5,"title":"KAN-8: API","headRefName":"kan-8","state":"MERGED","url":"p","body":""}]' ;;
  *"/branches"*) echo main ;;
  *"commits/aaaa"*) echo '{"filename":"public/cart.html","status":"modified"}' ;;
  *"commits/bbbb"*) echo '{"filename":"server/api.mjs","status":"added"}' ;;
  *) echo '' ;;
esac
`;
  fs.writeFileSync(gh, script, { mode: 0o755 });
  const code = new GithubGhCode({ gh, repos: ["o/r"] });
  const r = (await code.locate("KAN-2", { also: ["KAN-8"] })).repos[0];
  assert.deepEqual(r.commits!.map((c) => [c.message, c.via]), [["KAN-2: cart page", undefined], ["KAN-8 cart API", "KAN-8"]]);
  assert.equal(r.prs![0].via, "KAN-8");
  assert.deepEqual(r.files!.map((f) => [f.filename, f.via]), [["public/cart.html", undefined], ["server/api.mjs", "KAN-8"]]);
  const alone = (await new GithubGhCode({ gh, repos: ["o/r"] }).locate("KAN-2")).repos[0];
  assert.deepEqual(alone.commits!.map((c) => c.message), ["KAN-2: cart page"]);
});
