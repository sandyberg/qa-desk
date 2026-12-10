# qa-desk-dev evals

Run with `claude plugin eval plugins/qa-desk-dev --scaffold --no-publish --runs 1 --trust-plugin`.

## product-review (2026-12-05)

Two cases built from real history: screenshots of QA Desk as it was before each of its tester's two reviews that day,
graded on what the tester actually flagged (6 and 4 graders). One run per arm.

| Case | Before (with / without skill) | After rewrite (with / without) |
|---|---|---|
| product-review-qa-desk-morning | 0.17 / 0.33 | 0.83 / 0.17 |
| product-review-qa-desk-mid | 0.50 / 0.25 | 1.00 / 0.00 |

The old skill went deep on a few screens and missed jobs with no place on the page (commenting, results, who has a
ticket). The rewrite reads users from `.qa/product.md`, walks each user's job step by step, and adds orientation,
source-first, results-visible and space tests. Caveat: the same person wrote the graders and the rewrite, from the
same complaints, so these cases measure "finds what this tester found", not general review quality. New complaints
should become new cases before the skill is changed for them. After the runs, the report gained one required line
("does the page explain itself as a whole?") for the one grader still failing; not yet re-run.


