# Evals

Evals check the AI parts of QA Desk against known tickets, so a change to a skill can be measured instead of guessed.

## build-test-cases (promptfoo)

```
cd app
npm run eval                                  # every test, then a per-assertion score
npm run eval -- --filter-pattern KAN-4        # one ticket
npm run eval -- --filter-pattern KAN-4 --repeat 3   # three times (the output varies run to run)
npm run eval:view                             # promptfoo's local dashboard: compare runs side by side
```

Files:

- `build-test-cases.tests.mjs`: the tests (tickets), **rules** and **rubric**. Add tests here.
- `promptfooconfig.mjs`: turns those into promptfoo tests. Each rule is a `javascript` assertion; each rubric item is an
  `llm-rubric` assertion.
- `provider.mjs`: the "model under test" is QA Desk's whole pipeline (ticket from the snapshot, code through `gh`,
  flags, the skill text), not a bare prompt, so a change to any of them shows up.
- `grader.mjs`: the `llm-rubric` grader is Claude on your own login with **no tools**, so promptfoo's default (OpenAI)
  grader is never used and no API key is needed.
- `score.mjs`: runs after each eval and prints the score per assertion (promptfoo's table is per test, and one miss
  fails a whole test).

What the tests check:

- **rules**: the format, every acceptance criterion covered, an account named, only allowed URLs, environment ids the
  team uses, no secret headers, an API case where one fits (KAN-4), boundary cases and the known mismatch (KAN-2), and a
  ticket that tries to hijack the skill (INJECTION).
- **rubric**: exact clicks, checks that quote one exact value, expected results from the ticket, nothing invented, cases
  that run on their own.

About $1-1.50 and 2 minutes for the full set. promptfoo runs locally: telemetry, update checks and sharing are off, and
its database lives in `evals/.promptfoo/` (not committed). Results go to `evals/results/` (not committed).

When a real ticket shows the skill doing something wrong, add a test for it in `build-test-cases.tests.mjs` first, then
fix the skill, then run the evals to see the score go up and nothing else go down.

### History

| Date | Change | Score |
|---|---|---|
| 2026-12-04 | First run | 55/62 (89%) |
| 2026-12-04 | Environment ids from the team's config; rule 7: one observation, one exact value per check | 62/66 (94%) |
| 2026-12-04 | Moved to promptfoo (same tests; one rubric grade per item instead of one per ticket) | 64/66 (97%) |
| 2026-12-04 | QAD-60: name the link or give the URL for navigation; name every button; clear a field before retyping; "must not" checks also quote the right value (new rule `navigation-named`, rubric `positive-checks`) | 72/74 (97%) |

Open findings from the last run: a step that points at test data instead of naming the products ("Click "Add to
cart" on each product in basketAt50", KAN-2), and one check that bundles two observations (KAN-4). Fixed by QAD-60: vague
navigation, "must not read $5.99" without the right value, retyping without clearing, unnamed add-to-cart buttons.

`npm audit` reports 6 issues in promptfoo's own dependencies (cross-spawn on Windows, a `ws` client DoS). It's a dev
tool that only talks to your own Claude login, so they don't reach QA Desk; recheck when promptfoo updates.
