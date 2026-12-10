# Auto QA and code access: the QA Desk helper

```
test page (127.0.0.1:4173) --postMessage--> extension content script
  --> extension service worker --native messaging--> qa-helper (Node)
  --> claude -p --chrome (background, user's own /login, ANTHROPIC_API_KEY cleared)
  --> Claude in Chrome drives a new tab --> structured pass/fail/blocked --> back to the page
```

QA Desk is a **Claude artifact**, and this extension plus helper are the only things a tester installs. Once you approve
the artifact, it uses the helper for the two things a web page can't do: run Auto QA, and read the ticket's code with
your own `gh` login (read-only). QA Desk's checks (mismatches, flags) run in the page on what comes back.

```
artifact (claude.ai, in Chrome) --postMessage--> content script --> service worker (checks approval)
  --native messaging--> qa-helper --> run Auto QA, or gh: find a ticket's commits/PRs/files, read a file
```

## Recommended: a Chrome profile just for QA Desk

Install this extension and Claude in Chrome in a **separate Chrome profile** (Chrome → profile menu → Add), and sign in
to claude.ai there. Then:
- Artifacts you open in your everyday profile can't see the extension at all.
- Auto QA's browser runs in that profile, so it never touches your personal logins (email, banking, work apps).
- The native helper is registered for all of Chrome, but only this extension's ID may start it, and the extension
  lives only in the QA Desk profile.

## Setup (once)

1. Install the GitHub CLI and sign in (`gh auth login`) for code checks.
   `./helper/install.sh` registers the native host `com.qadesk.auto_qa` for Chrome. The helper is TypeScript
   (`helper/qa-helper.mts`) that Node 22.18 or later runs directly; re-run `install.sh` after updating from a version
   whose helper was `qa-helper.mjs`, so Chrome starts the new file. Only the extension ID
   `abfibmaohehnbfilmplgiokcfgghklee` may start it (the ID is fixed by `key` in `extension/manifest.json`).
2. Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → pick `auto-qa/extension`. The extension is
   plain JavaScript with no build step: Chrome loads that folder as it is.
3. Install **Claude in Chrome** (https://claude.ai/chrome), sign in with the same claude.ai account as
   Claude Code, restart Chrome once, and allow it on `127.0.0.1`.
4. `node serve.mts`, then open http://127.0.0.1:4173/

## Safety rails

- Allowed URLs: `config/allowed-urls.json` has two lists. `pageOrigins` may *start* runs (POC page, QA Desk);
  `targetOrigins` may be *tested* (those plus the demo app's UAT, prod and dev: 4180, 4181, 4182, and QA Desk itself with a stand-in Jira: 4203), so a page under test can't start
  a run. This file is the one list: after changing it run `node auto-qa/scripts/sync-allowlist.mts` (it writes the
  extension's `allowlist.js` and manifest `matches`) and reload the extension. A test fails if they drift. The prompt forbids other sites and the run reports `blocked`.
- Runs take a QA Desk `testCase` (`plugins/qa-tools/skills/build-test-cases/test-case.schema.json`: account, steps, WHAT TO CHECK) and a
  `mode`. **auto**: Claude judges each check pass / fail / unsure and the result waits for a tester's approval.
  **guided**: Claude only does the steps and reports what it saw; the tester judges each check in QA Desk. The result is a
  `testResult` (`app/schemas/test-result.schema.json`).
- Evidence: Claude takes a screenshot at each check and names it (`CHECK n`); the helper shrinks it to a JPEG with macOS
  `sips` (under Chrome's 1 MB message limit) and sends it to the page, which stores it in the artifact's `assets`.
- **API cases** (`kind: "api"`) don't use Chrome. The helper sends the case's `requests` itself: only to an allowed
  origin (the path is joined to it), no cookies, redirects not followed, 15 s per request, 64 KB of body kept, and no
  Cookie or Authorization headers (no secrets in cases). Checks with an `expect` rule are decided by the rule; the rest
  are judged by Claude with **no tools at all** (`--tools "" --strict-mcp-config`), reading the transcript as data. The
  transcript (each request as curl, then the response) is the evidence. Measured: ~5 s and ~$0.04 against ~40 s and
  ~$0.45 for a browser case.
- **Pre-flight** (QAD-10): before a browser run the helper checks Claude Code is installed and signed in with a
  claude.ai login, Claude in Chrome is installed, `gh` is signed in, and the site is allowed and answering. Anything
  missing stops the run before Chrome opens, with the fix; QA Desk's Setup lists the same checks.
- **Sign-in pages and tester steps** (QAD-59): a run that meets a sign-in, SSO, two-factor, CAPTCHA or "verify it's you"
  page it wasn't told to use stops without typing anything, and reports what it needs. Steps a case lists in
  `humanSteps` (a code from a phone, a real device) are handed to the tester: the run stops before the step with its
  tab open, the tester does it, clicks *Done, continue*, and the same Claude session resumes in the same tab. Only
  these runs keep a Claude session (needed to resume); a run waits 30 minutes at most.
- Claude Code gets only the `mcp__claude-in-chrome` tools; Bash, Edit, Write, WebFetch and WebSearch are denied, and
  `dontAsk` mode refuses anything else. No session is saved.
- `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` are removed from the run environment; QA Desk never sees Claude credentials.
- **Claude artifacts must be approved, one by one.** Every artifact runs on the same claude.ai hosts, so the extension
  only answers an artifact after you click *Allow* in an extension-owned window that shows the artifact's address. The
  artifact is identified by the tab's `claude.ai/artifact/<id>` URL, which the page can't fake. Remove approvals from
  the toolbar button. `artifactBridge.enabled: false` in `config/allowed-urls.json` turns the whole bridge off.
- Code access is read-only and narrow: `locate` (a ticket key plus `owner/repo` names), `deployments` and `includes`
  (which commit is on each environment) and `read` (one file at a ref,
  400 KB max, no `..`). It runs `gh` with your own login, so it sees only repos you can already read. Nothing else
  on the computer is reachable from the page.
- The extension's content script is on claude.ai pages too, but it stays silent until a page says hello, and it only
  relays messages within its own frame.
- Closing the test page cancels the run; runs time out after 10 minutes.
- "Show terminal" opens Terminal.app with `open` (no Automation permission needed) tailing the run log.

Run artifacts: `~/.qa-desk/runs/<runId>/` (`terminal.log`, `stream.jsonl`, `result.json`).

## Command-line cases (QAD-58)

A case with `kind: "cli"` runs a command on this computer instead of opening a site, such as the repo's unit tests.
The page never sends a command line: the case names a command from `config/commands.json` and adds arguments that must
match that command's `args.pattern` (at most `args.max`; nothing starting with `-`, no `..`). The helper then:

1. clones the command's `repo` (shallow, at the case's `ref` if given) with your own `gh` login into the run folder;
2. runs the optional `setup` argv, then the command's `argv` plus the case's arguments, with no shell, a minimal
   environment (no Claude or cloud keys) and the command's `timeoutSec`;
3. decides checks that have rules (`exitCode`, `outputContains`, `outputLacks`); in an Auto QA run Claude judges the
   rest from the output, with no tools; then deletes the clone.

Running a command runs that repo's code on your computer: list only repos you trust. Remove an entry to turn it off.
The extension lets `cli` runs through without a target URL, because the helper's list is the gate.
