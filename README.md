# QA Desk

**Your testing desk for Jira tickets, with Claude as your test partner.**

Before you can test a ticket, you usually go digging: Jira for what was asked, GitHub for what was built, Slack and
comments for why they differ, deploy logs, feature flags, test accounts. QA Desk gathers all of it around the ticket,
calls out where the code and the ticket disagree, and has Claude write the test cases, run them with you in Chrome and
explain failures. You make every call before anything changes in Jira.


![QA Desk: your testing desk for Jira tickets, with Claude as your test partner](docs/qa-desk-intro.png)

**▶ Watch the 2-minute demo below:** one ticket, start to finish, from digging through Jira and GitHub to a failed
check Claude triages for you.

https://github.com/user-attachments/assets/cc945e60-c5dc-4ced-a8a3-f174158baeb6

**[Open the live demo](https://claude.ai/artifact/RADFe46F6HxEXRggcNCkfk)** (sample Jira project and a demo shop:
[sandyberg/qadesk-demo-app](https://github.com/sandyberg/qadesk-demo-app))

- **Everything about a ticket in one place**: acceptance criteria, the commits and PRs behind it (including linked
  subtasks), where it's deployed, feature flags that differ between test and production, and test accounts that fit.
- **Mismatches called out**: "the ticket says free shipping from $50, the code uses $75", with the Jira comment that
  explains why.

- **Test cases from Claude Code skills**: exact clicks and one exact value per check, run guided or as Auto QA in
  Chrome, with a screenshot per check.
- **The tester decides**: Claude triages failures and drafts the Jira comment or bug; nothing posts until you approve.
- **Measured**: every skill has evals that run it with and without the plugin.

It ships as two things:

| | What | Who installs it |
|---|---|---|
| **QA Desk** | A Claude artifact (one page in claude.ai) plus a Chrome extension and a small native helper, so Claude can drive Chrome and read code with your own `gh` login | Testers |
| **qa-tools** | A Claude Code plugin with the skills behind it, usable in any repo on their own | Anyone who writes or plans tests |

## qa-tools (the plugin)

| Skill | What it does |
|---|---|
| `build-test-cases` | Turns a ticket (acceptance criteria, comments, code, flags) into lean QA test cases: exact clicks, one exact value per check, UI, API or command line, steps a person must do marked for hand-off |
| `triage-failure` | Decides what a failed run means: part of the ticket (send it back), a separate bug (draft one), or a test or environment problem |
| `plan-tests` | Reads a branch's diff and lists the tests it owes: kind, place, exact assertion, and which exist, are weak, or are missing |
| `unit-tests` | Unit tests with expected values from the spec, never the code, and a **break-it check** proving each one can fail |
| `component-tests` | One service or UI component run for real through its user's door, only the outside world faked |
| `integration-tests` | Acts through one service's API and asserts the effect through another's, against running services, nothing mocked between them |
| `e2e-tests` | Playwright tests that fail when the feature breaks: role locators, exact values, owned data, failures sorted into environment, test and app bugs |
| `product-review` | Reviews a product screen the way a first-time user meets it, against the users and jobs in the repo's `.qa/product.md` |

```
/plugin marketplace add sandyberg/qa-desk
/plugin install qa-tools@qa-desk
```

Every skill is measured: `plugins/qa-tools/evals/` runs each case with and without the plugin
(`claude plugin eval`), and `app/evals/` scores `build-test-cases` on known tickets with promptfoo. See the READMEs
there for scores.

## QA Desk (the app)

- **Testing**: tickets by Jira status with deploy chips (Dev / UAT / Prod), the ticket's mismatches and flag
  differences, its test cases with *Guided run* (Claude drives, you judge) and *Auto QA run* (Claude judges, with a
  screenshot per check, waiting for your approval), and *Update the tracker?* once every case passes.
- **Auto QA**: every automated case and Claude's verdicts, with Approve / Reject and *Run all*.
- **Safety**: only allowed URLs; a claude.ai login (never an API key, never your credentials); each artifact approved
  in the extension; pre-flight checks before every run; it stops at sign-in pages and hands steps only a person can
  do back to you.

Read more: `artifact/README.md` (the page), `auto-qa/README.md` (extension, helper, safety rails), `app/README.md`
(connectors and the dev server).

## Layout

```
artifact/          build the page into artifact/dist/ and publish it as a Claude artifact
app/web/           the page; app/web/core/ is the analysis (shared, plain JavaScript)
app/server/        development host and connectors (Jira over MCP, gh, flags)
app/evals/         promptfoo evals for build-test-cases
auto-qa/           Chrome extension, native helper, allowed URLs
plugins/qa-tools/  the Claude Code plugin: skills and their evals
.qa/               this repo's own setup for the skills: product brief
```

## Run the checks

```
cd app && npm install && npm test
node auto-qa/scripts/sync-allowlist.mjs --check
claude plugin validate plugins/qa-tools
```

## Licence

MIT. See `LICENSE`.
