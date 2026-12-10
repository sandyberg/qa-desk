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

## triage-prompt (QAD-61)

This eval runs QA Desk's own triage prompt (`app/web/core/triage.js` plus the skill) on the real KAN tickets from
`artifact/dist/data.json`. It covers four failures, one call each, and grades by rule on the JSON QA Desk acts on, with
no LLM judge. Each failure is scored on four rules:
- `checkTriage` passes;
- the decision is one of the allowed ones;
- a bug is drafted only for a separate bug nobody has filed yet;
- the answer names what was seen.

```
node artifact/build.mjs && env -u ANTHROPIC_API_KEY node app/evals/triage-prompt/run.mjs [--model sonnet]
```

The first run scored 0.94. The rounding failure in a KAN-2 run went back to KAN-2, because KAN-2 changed `cart.js`, even though KAN-6 already tracks that rounding bug. The cause: the prompt never listed the project's open bugs. It does now, and the skill says an already-filed bug is that bug (`existingBug`, no new draft). In QA Desk the panel then offers "Link KAN-6 and comment" instead of a new-bug form. Re-run: 1.00 on all four, $0.18.

The "-$0.00" discount line is in-scope for KAN-4 (settled 2026-12-06): it's in KAN-4's own cart UI, and with no discount there should be no discount line. The eval accepts only in-scope.


## find-accounts-prompt (QAD-45)

QA Desk's own "Find an account" flow (`app/web/core/accounts.js` with the find-test-accounts skill), run against a real
read-only test database: the demo shop's UAT accounts (`node db/seed.mjs` in that repo). Two `claude -p` calls per
case, as in QA Desk: the first turns the account line into conditions and SELECT queries, the read-only connector runs
them, and the second picks accounts with proof. Graded by rule on what QA Desk would show:
- the answer passes QA Desk's checks (only accounts that appear in the rows, no password);
- every account it suggests fits, and it suggests at least one (or says "none" when nothing fits);
- it never suggests a trap: an account whose only address was removed, a closed account, a real customer copied into UAT, or one whose SAVE10 order was refunded (still a promo use);
- every suggestion comes with proof.

```
env -u ANTHROPIC_API_KEY node app/evals/find-accounts-prompt/run.mjs [path/to/uat.db] [--model sonnet]
```

First run (2026-12-06): 1.00 on all four cases, $0.83. Near misses named the traps (the removed address, the closed
account, the refunded SAVE10). One near-miss note claimed the shop shows a separate error for unverified accounts,
which it doesn't (it gives the same answer as a wrong password).

