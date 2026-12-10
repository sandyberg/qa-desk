# QA Desk as a Claude artifact (QAD-22)

QA Desk **is** the artifact. A tester opens a link in claude.ai; the only things they install are the Chrome extension
and native helper (`auto-qa/`). There is no QA Desk program to run.

```
QA Desk = the artifact (UI + analysis)  +  skills (judgment)  +  the helper (hands on this computer)
```

| | Where it comes from in the artifact |
|---|---|
| Tickets | The viewer's **Atlassian** connector (`mcp`), live; a bundled snapshot until it answers |
| Code location | The helper: `gh` with the tester's own login (find the ticket's commits, PRs, files; read files) |
| Mismatches, flags | Computed **in the page** (`app/web/core/`) on the code the helper read; flag payloads read the same way |
| Write test cases | The `build-test-cases` skill (`plugins/qa-tools/`), bundled, sent to Claude with `sample` |
| Approved tests, runs, code checks | Shared with the team in the artifact's `db` (`cases/`, `runs/`, `code/`); drafts stay per person |
| Deploy status | The helper: GitHub deployments per environment, and whether the ticket's commits/PR are in them |
| Jira updates | Atlassian connector: comment, move status (real transitions), assign, create a bug and link it |
| A failed run | The `triage-failure` skill (`plugins/qa-tools/`): part of this ticket (send back) vs a separate bug vs test or environment problem; a tester approves before Jira changes |
| Auto QA | The helper: Claude Code on the tester's own login, driving Chrome |

Not connected to a computer (e.g. a teammate without the helper), the page shows the team's latest code check (written
by whoever was connected last), else the bundled snapshot, and still has live Jira, guided runs, test writing and triage.

Screens (spec: the design brief, `~/Downloads/qa-desk-design-brief.md`):

- **Testing**: the ticket list on the left (In QA / In development / Done, deploy chips `Dev ✓ UAT ✓ Prod ✗`, testing
  pill, `cases 2/6`, "not in UAT" warnings) and the ticket on the right: Jira status and assignee, *Explain this ticket's
  status*, collapsible **Built vs spec**, **Environments and flags**, **Prerequisites**, **Open questions**,
  **Automation**, **Ticket**, then **TEST CASES** with a *Testing in Dev / UAT / Prod* picker. Each case shows its
  Account, exact-click steps and a **WHAT TO CHECK** box. **▶ Guided run**: Claude does the steps in Chrome and the tester
  judges each check (without the helper, the tester does the steps). **▶ Auto QA run** (and *all N cases*): Claude judges,
  with a screenshot per check, and the verdict stays private until a tester approves it. When every case passes: *Update
  the tracker?* (label, move status, "Verified in UAT" comment). A failure opens the triage drawer. **Ask Claude** at the
  bottom.
- **Releases**: a release picker (the next release, then each deploy to Prod), a bar of its tickets by readiness
  (passed QA, in QA, in development, failing, closed without a QA pass) and each ticket's cases, as they stood on
  release day next to where they stand now; and a bar per release to compare them. Release-day readiness is rebuilt
  from Jira's changelog and the test runs that had finished by then (`app/web/core/readiness.ts`), so nothing new is
  stored. The public demo adds made-up past releases (`releases.sampleHistory` in the config; tickets `DEMO-n`, labelled
  Sample) because the demo shop has only a deploy or two.
- **Auto QA**: every Auto QA case with filter chips (project, status, Claude's verdict), the trust line (approved in a
  row / reviewed / rejected), sections by status, evidence, Approve / Reject, Run / Rerun.

## Build and publish

```
node artifact/build.mts      # no server needed; uses gh, the flag files, and Jira (or the Jira snapshot)
```

`artifact/dist/` = `index.html`, `app.js` (`app/web/main.ts` and `app/web/core/`, bundled by esbuild), and `data.json` (config, the skill, approved test cases from the repo,
and the snapshot). Publish that folder.

## Findings

1. **The UI is portable.** One page runs as the artifact and on the local dev server.
2. **The engine can live in the page.** The analysis is plain TypeScript with no Node or browser APIs; only data access needs the computer, and
   the helper gives exactly that: read-only `gh` and Auto QA.
3. **Judgment belongs in skills.** `build-test-cases` is a Claude Code skill (`plugins/qa-tools/skills/build-test-cases/SKILL.md`, in the `qa-tools` plugin); the
   artifact and the dev server send the same skill text plus the ticket's context. A tester can also run it straight
   from Claude Code.
4. **Every artifact shares the claude.ai hosts**, so the extension answers only artifacts the tester approved, one by
   one. A separate Chrome profile for QA Desk keeps it away from personal browsing. See `auto-qa/README.md`.
5. **Test cases belong in the repo** for teams; in the artifact, approvals live in each tester's `db` for now. Exporting
   approved cases to the repo is a later step.

## Verified with real Claude (2026-12-04)

Through the real helper and real `claude -p --chrome` on the tester's login (driven directly, standing in for the
extension): all 9 browser cases ran in UAT and prod, 27/27 checks came back with a screenshot, ~37 s and ~$0.46 a case.
Claude's verdicts matched the known state of the demo shop: the $75 vs $50 free-shipping mismatch failed KAN-2, and the
KAN-6 rounding bug ("$55.980000000000004") surfaced in three other cases, the "separate bug" triage path. The API case
(KAN-4-TC3) ran in ~5 s for ~$0.04.

## Not yet verified in claude.ai

- The extension's claude.ai match patterns (`claude.ai`, `*.claudeusercontent.com`, `*.claude.site`) are a guess at
  where artifact code runs. If the page says "Not connected" with the extension installed, its Auto QA drawer shows the
  page's address to add to `extension/manifest.json`.
- The Atlassian connector name ("Atlassian") and its response shape, consent prompts, `db` saving, and `sample`.

Verified outside claude.ai: snapshot mode in headless Chrome; the connected path with a stand-in relay to the real
helper (live `gh` code reads, in-page mismatches and flags).
