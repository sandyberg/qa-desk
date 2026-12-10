# Agents working on QA Desk

`CLAUDE.md` is the source of truth for this repo; read it first. The rules every agent follows, whatever tool it runs in:

- **Tests a change owes.** Before opening a PR, work out which tests the branch's diff owes with the `plan-tests` skill
  (`plugins/qa-tools/skills/plan-tests/SKILL.md`, from the qa-tooling submodule; run `git submodule update --init` if the
  folder is empty). Write the tests it marks missing, following the matching skill in `plugins/qa-tools/skills/`
  (`unit-tests`, `component-tests`, `integration-tests`, `e2e-tests`). Put the plan in the PR description, saying which
  rows are covered and why any are skipped.
- **Checks before a PR:** `cd app && npm install && npm test` (TypeScript check, then unit tests),
  `node auto-qa/scripts/sync-allowlist.mts --check`, and `claude plugin validate plugins/qa-desk-dev` when Claude Code is
  available.
- Change QA skills in the qa-tooling repo, then bump the submodule; don't edit `plugins/qa-tools/` here.
- Never print or commit `.env`.
