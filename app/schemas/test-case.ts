// TypeScript shape of a QA Desk test case: plugins/qa-tools/skills/build-test-cases/test-case.schema.json (in the
// qa-tooling submodule). The schema is the contract; test/schema-types.test.ts fails if these keys drift from it.

export type TestLevel = "unit" | "component" | "integration" | "e2e" | "manual";
export type TestAutomation = "manual" | "auto-qa";
export type TestKind = "ui" | "api" | "cli";
export type HttpMethod = "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS";

/** A rule that decides an API or CLI check without a judge. */
export interface CheckExpect {
  /** Which request (1-based); default the last */
  request?: number;
  status?: number;
  /** Dot path into the JSON body, e.g. features.promo-codes.defaultValue */
  path?: string;
  /** Value the path must equal (any JSON value) */
  equals?: unknown;
  exists?: boolean;
  bodyContains?: string;
  header?: { name: string; contains?: string };
  /** CLI: the exit code the command must end with */
  exitCode?: number;
  /** CLI: text the output must contain */
  outputContains?: string | string[];
  /** CLI: text the output must not contain */
  outputLacks?: string | string[];
}

/** One entry under WHAT TO CHECK. */
export interface TestCheck {
  check: string;
  /** The bug or risk this check guards against, when there is one. */
  guards?: string;
  expect?: CheckExpect;
}

/** API cases: one request to send. The path is joined to the environment's base URL. */
export interface ApiRequest {
  method: HttpMethod;
  path: string;
  headers?: Record<string, string>;
  /** JSON body (object/array) or a string */
  body?: unknown;
}

/** CLI cases: which allowed command to run (auto-qa/config/commands.json), never a command line. */
export interface CaseCommand {
  name: string;
  args?: string[];
  /** Branch, tag or commit to run at; default the repo's default branch */
  ref?: string;
}

export interface TestCase {
  /** <TICKET>-TC<n>, e.g. KAN-2-TC1 */
  id: string;
  ticket: string;
  title: string;
  level: TestLevel;
  automation: TestAutomation;
  /** Leave it out for ui. */
  kind?: TestKind;
  /** Which test account to use and where to find it. Never a real password. */
  account?: string;
  /** Only when the case is tied to one environment. */
  environment?: string;
  /** Start URL. Auto QA only runs on allowed origins. */
  url?: string;
  /** Acceptance criteria numbers this case covers */
  covers?: number[];
  preconditions?: string[];
  /** Test data. Never real credentials or personal data. */
  data?: Record<string, string | number | boolean>;
  /** Feature-flag values this case assumes */
  flags?: Record<string, unknown>;
  steps: string[];
  checks: TestCheck[];
  tags?: string[];
  notes?: string;
  source?: "human" | "build-test-cases";
  requests?: ApiRequest[];
  /** Step numbers (1-based) a person must do. */
  humanSteps?: number[];
  command?: CaseCommand;
}
