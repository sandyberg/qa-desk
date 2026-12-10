# QA Desk

Built as a product: every outside tool is a swappable connector. Written fresh; no code, data or keys from any former employer.

- QA Desk is a tester's re-skinned Jira, delivered as a Claude artifact (one page). Testers install only the extension + native helper. Artifact = UI and analysis (`app/web/core/`, shared with the dev server); skills = judgment (the `qa-tools` plugin from the qa-tooling repo, a git submodule at `plugins/qa-tools/`: change skills there and bump the submodule; QA Desk-only dev skills like product-review are in `plugins/qa-desk-dev/`); helper = hands (Auto QA, read-only `gh`, read-only test data from connections set on the tester's computer, never prod). `app/server` is a dev host.
- Jira: agreed scope and status. `gh`: where the code is. Jira comments and Slack: why they differ.
- Call out mismatches, including feature flags (GrowthBook first) that differ between test and prod.
- Auto QA: our Chrome extension -> native helper -> background Claude Code on the user's own `/login` -> Claude in Chrome. Only allowed URLs. API keys can't drive Chrome; clear `ANTHROPIC_API_KEY` for runs. Never collect users' Claude credentials.
- V1 (target: days from 2026-12-04), local, one tester: Jira tickets, code location, mismatches, flag differences, `build-test-cases`, pass/fail with Jira update, Auto QA tab.
- Later: Slack, "why it differs", release readiness, other connectors, team sharing, other skills.
- Order: Auto QA POC (done), QA Desk foundation (MCP client spike, Jira connector, app shell, demo app + KAN tickets), QA Desk core (code location, mismatches, flags), test-case format + `build-test-cases`, pass/fail + Jira update, Auto QA tab.
- Build work is tracked in Jira project QAD (private); KAN holds demo data only.
- Code is TypeScript (strict). Node 22.18+ runs `.ts`/`.mts` directly (type stripping: no enums, `import type` for types, imports name the `.ts` file). The page is `app/web/main.ts` + `app/web/core/`, bundled by esbuild into `app.js` (`app/scripts/bundle-web.ts`: per request in the dev server, into `artifact/dist/` by `artifact/build.mts`). Shared data types: `app/web/core/types.ts`, test cases and results in `app/schemas/*.ts` (a test keeps them in step with the JSON schemas). `npm test` in `app/` runs `tsc --noEmit` then the unit tests. The Chrome extension stays plain JS (Chrome loads it unbuilt). No `any` without a comment saying why.
- Tests a change owes: before opening a PR, run the `plan-tests` skill (qa-tools plugin, from the qa-tooling submodule) on the branch. Write the tests it marks missing with the matching qa-tools skill (`unit-tests`, `component-tests`, `integration-tests`, `e2e-tests`), and put its plan in the PR description, saying which rows are covered and why any are skipped.
- Never print or commit `.env`.
- Jira auth: Atlassian MCP (https://mcp.atlassian.com/v2/mcp) with OAuth, no API token. QA Desk's local server calls the same MCP tools directly as an MCP client (`app/`, `npm run jira:login`); works on the Free plan (QAD-11, 2026-12-04).
