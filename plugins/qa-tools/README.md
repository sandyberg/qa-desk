# qa-tools

A Claude Code plugin with QA Desk's skills. Every skill works on its own in any repo; QA Desk uses the same files.
The test-writing skills share one rule: tests that catch bugs, not tests that raise coverage.

| Skill | What it does |
|---|---|
| `build-test-cases` | Turns a ticket (acceptance criteria, comments, code, flags) into lean QA test cases with exact steps and WHAT TO CHECK, in QA Desk's format (`test-case.schema.json`): UI or API. A tester approves them. |
| `triage-failure` | Decides what a failed run means: part of the ticket (send it back), a separate bug (draft one), or a test or environment problem. A tester approves before Jira changes. |
| `plan-tests` | Reads a branch's diff and the ticket, and lists the tests the change owes: kind (unit, component, integration, story, E2E), where each goes, what it must assert, and which exist, are weak, or are missing. Bug mode picks the one failing test that proves a bug. |
| `tag-fix-versions` | Reads a release's commit range in git (tag or deploy to the one before it), finds the tickets that really shipped (reverts and earlier work left out), and proposes the Jira fix versions they're missing. Never removes a version; Jira changes only after a person approves. |
| `find-test-accounts` | Finds accounts in the test environment that fit a case's account line ("signed in, cart empty, no saved address"), proves each with the rows that show it, warns about near misses (locked, soft-deleted data), and says how to create one when none fits. Read-only; never production; never prints secrets. |
| `unit-tests` | Writes or reviews unit tests. Expected values come from the spec, never from the code under test; one exact assertion per behaviour; a required **break-it check** proves each new test fails when the line it protects is broken. |
| `component-tests` | One service or UI component run for real through its user's door (the HTTP API against a real test database; a component driven like a user with the network mocked). Only the outside world is faked. |
| `integration-tests` | Act through one service's API and assert the effect through another's, against running services, nothing mocked between them. Polls for async effects with a deadline, never sleeps. |
| `e2e-tests` | Playwright tests that fail when the feature breaks: role and label locators, web-first assertions on exact values, data each test owns, only third parties mocked, failures sorted into environment, test and app bugs. |
| `product-review` | Reviews a product screen or flow the way a first-time user meets it: can they tell what it is, what to do next, and finish their job without leaving? Reads the users and their jobs from `.qa/product.md`. |

Every test-writing skill gets its expected values from the spec, never from the code, and proves each new test can fail
(the break-it check). Coming: test data and release skills (QAD-29, QAD-30).

Evals: `build-test-cases` has promptfoo evals in `app/evals/`; the test-writing skills will use `claude plugin eval`.

## Install

From a clone of this repo:

```
/plugin marketplace add ./
/plugin install qa-tools@qa-desk
```

Or for one session: `claude --plugin-dir plugins/qa-tools`.

## Example

Asked for unit tests for "orders of $50.00 or more ship free" on the demo shop (whose code says $75), `unit-tests`
wrote seven tests with literal expected values from the ticket. Three fail, and it reported the $50 vs $75 mismatch
instead of changing them to pass. It showed the existing tests couldn't catch a wrong threshold or fee (they compare
against the code's own constants), ran a break-it table over seven one-line changes, and flagged that the cart page
formats money without two decimals. About 2 minutes and $0.65 on a Claude subscription login.

## Setup each repo can add

Skills work with no setup. A repo can tune them with files in `.qa/`:

| File | Used by | What it holds |
|---|---|---|
| `.qa/product.md` | product-review | Who uses the product, the job each came to do, their words |
| `.qa/testing-strategy.md` | build-test-cases | The team's rules for test cases (replaces the default) |
