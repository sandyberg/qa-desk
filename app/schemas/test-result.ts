// TypeScript shape of app/schemas/test-result.schema.json: the outcome of running one test case once. The schema is the
// contract; test/schema-types.test.ts fails if these keys drift from it.

export type ResultStatus = "pass" | "fail" | "blocked";
export type CheckStatus = "pass" | "fail" | "unsure" | "skipped";
export type Runner = "manual" | "guided" | "auto-qa";
export type ReviewState = "pending" | "approved" | "rejected";

export interface CheckResult {
  index: number;
  status: CheckStatus;
  /** What was on screen, quoted where it matters */
  observed?: string;
  /** A screenshot of what was seen: the artifact asset path (/_blob/<id>) */
  evidence?: string;
  /** The tester's note */
  note?: string;
}

/** Auto QA results wait for a tester: pending until approved or rejected. */
export interface Review {
  state: ReviewState;
  by?: string | null;
  at?: string;
  note?: string;
}

/** The run stopped because a person is needed (QAD-59). */
export interface NeedsYou {
  kind: "sign-in" | "tester-step" | "other";
  step?: number;
  detail: string;
}

export interface TestResult {
  caseId: string;
  ticket: string;
  status: ResultStatus;
  runner: Runner;
  runId?: string;
  environment?: string;
  finishedAt: string;
  summary?: string;
  /** Who ran it (an opaque user id) */
  by?: string | null;
  checks: CheckResult[];
  review?: Review;
  /** API runs: each request as curl and what came back. */
  transcript?: string;
  needsYou?: NeedsYou;
}
