// QA Desk's core data, shared by the page, the dev server, the artifact build and the helper. Types only: nothing here
// exists at run time. Test cases and results mirror the JSON schemas (app/schemas/).
import type { TestCase } from "../../schemas/test-case.ts";
import type { TestResult, NeedsYou } from "../../schemas/test-result.ts";
import type { ReleaseSnapshot } from "./readiness.ts";

export type { TestCase, TestCheck, CheckExpect, ApiRequest, CaseCommand, TestKind, TestLevel, TestAutomation, HttpMethod } from "../../schemas/test-case.ts";
export type { TestResult, CheckResult, CheckStatus, ResultStatus, Runner, Review, ReviewState, NeedsYou } from "../../schemas/test-result.ts";

// ---------- tickets (tracker-neutral; web/core/jira.ts turns Atlassian MCP rows into these) ----------

export type StatusCategory = "todo" | "inprogress" | "done";

export interface TicketComment {
  id: string;
  author: string;
  created: string;
  body: string;
}

export interface FixVersion {
  id?: string | null;
  name: string;
  released?: boolean;
  releaseDate?: string | null;
}

/** Links pulled from the description text. */
export interface TicketLinks {
  repos: string[];
  prs: { repo: string; number: number }[];
  /** "test" | "uat" | "dev" | "prod" | … -> url, as the ticket names them */
  envs: Record<string, string>;
}

/** A subtask or linked ticket; `how` is "subtask" or the link's wording from this ticket's side. */
export interface RelatedTicket {
  key: string;
  how: string;
  summary: string;
  status: string;
}

export interface StatusChange {
  at: string;
  from: string;
  to: string;
}

export interface Ticket {
  key: string;
  summary: string;
  type: string;
  status: string;
  statusCategory: StatusCategory;
  priority: string | null;
  assignee: string | null;
  labels: string[];
  fixVersions: FixVersion[];
  updated: string | null;
  closedAt: string | null;
  url: string | null;
  /** markdown */
  description: string;
  acceptanceCriteria: string[];
  comments: TicketComment[];
  links: TicketLinks;
  related: RelatedTicket[];
  statusHistory: StatusChange[];
}

// ---------- code (a code connector's locate() result) ----------

export interface CodeCommit {
  sha: string;
  message: string;
  date?: string;
  author?: string;
  url?: string;
  merge?: boolean;
  /** A linked ticket that brought this commit in (QAD-39) */
  via?: string;
}

export interface CodePr {
  number: number;
  title: string;
  state: string;
  url: string;
  headRefName: string;
  mergedAt?: string | null;
  isDraft?: boolean;
  via?: string;
}

export interface ChangedFile {
  filename: string;
  status: string;
  additions?: number;
  deletions?: number;
  /** Open PR the file comes from (read at its branch) */
  viaPr?: number;
  via?: string;
}

export interface RepoCode {
  repo: string;
  /** Set when the repo couldn't be read: "unknown", not "no code". */
  error?: string;
  commits?: CodeCommit[];
  prs?: CodePr[];
  branches?: string[];
  files?: ChangedFile[];
}

export interface CodeLocation {
  key?: string;
  found: boolean;
  repos: RepoCode[];
}

/** A changed file chosen to read (web/core/code.ts), and once read, its source. */
export interface FileToRead {
  repo: string;
  filename: string;
  ref: string;
  test: boolean;
}
export interface SourceFile extends FileToRead {
  source: string;
}

// ---------- deploys ----------

export interface DeployHistoryEntry {
  sha: string;
  createdAt: string;
  url: string | null;
  ref?: string;
}

export interface Deploy {
  sha: string;
  ref?: string;
  createdAt: string;
  url: string | null;
  history?: DeployHistoryEntry[];
}

/** repo -> env -> latest deploy */
export type RepoDeploys = Record<string, Deploy>;
export type DeploysByRepo = Record<string, RepoDeploys>;

export type DeployState = "on" | "partly" | "off" | "none";

export interface ReleasedIn {
  repo: string;
  sha: string;
  createdAt: string;
  url: string | null;
}

export interface EnvDeployStatus {
  state: DeployState;
  sha?: string;
  createdAt?: string;
  url?: string | null;
  released?: ReleasedIn | null;
}

/** env id -> status */
export type DeployStatus = Record<string, EnvDeployStatus>;

/** `includes(repo, ref, sha)`: is ref part of sha? */
export type IncludesFn = (repo: string, ref: string, sha: string) => Promise<boolean>;

// ---------- feature flags (GrowthBook SDK payloads) ----------

export interface FlagRule {
  enabled?: boolean;
  condition?: Record<string, unknown>;
  force?: unknown;
  coverage?: number;
  variations?: unknown[];
  weights?: number[];
}

export interface FlagFeature {
  defaultValue?: unknown;
  rules?: FlagRule[];
}

export interface FlagPayload {
  features?: Record<string, FlagFeature>;
}

export type FlagState = "on" | "off" | "partial" | "value" | "missing";

export interface FlagExposure {
  state: FlagState;
  text: string;
}

/** One flag across environments: flagTable() row. */
export interface FlagRow {
  key: string;
  /** env -> default value (null when the env doesn't define it) */
  values: Record<string, unknown>;
  exposure: Record<string, FlagExposure>;
  differs: boolean;
}

export interface FlagUse {
  repo: string;
  file: string;
  ref: string;
}

export interface RelevantFlag {
  key: string;
  values: Record<string, unknown> | null;
  exposure: Record<string, FlagExposure> | null;
  differs: boolean;
  unknown: boolean;
  mentionedInTicket: boolean;
  usedIn: FlagUse[];
}

export interface FlagAnalysis {
  environments: string[];
  relevant: RelevantFlag[];
  differences: RelevantFlag[];
  allFlags: FlagRow[];
  codeError: string | null;
}

// ---------- mismatches (Jira scope vs code) ----------

export type FactKind = "text" | "ident" | "amount";
export type FactStatus = "match" | "partial" | "tests-only" | "missing";
export type CriterionStatus = "match" | "partial" | "mismatch" | "unchecked";

export interface FactHit {
  file: string;
  test?: boolean;
  how: "exact" | "template" | "partial";
  line?: string;
}

/** Why an amount is missing: a comment names an amount the code does use. */
export interface AmountExplanation {
  author: string;
  created: string;
  amountInCode: string;
  body: string;
}

export interface Fact {
  kind: FactKind;
  value: string;
}

export interface CheckedFact extends Fact {
  status: FactStatus;
  hits: FactHit[];
  explanation: AmountExplanation | null;
}

export interface CriterionCheck {
  index: number;
  text: string;
  status: CriterionStatus;
  facts: CheckedFact[];
}

export interface MismatchAnalysis {
  key: string;
  hasCode: boolean;
  files?: FileToRead[];
  criteria: CriterionCheck[];
  summary: { mismatches: number; partial: number; unchecked: number };
  /** Set by hosts when the code couldn't be read */
  codeError?: string | null;
}

// ---------- config (app/qadesk.config.json) ----------

export interface Environment {
  id: string;
  label: string;
  aliases?: string[];
  url?: string;
}

export interface DeploySource {
  source?: "deployments" | "tags";
  /** env -> tag glob */
  tags?: Record<string, string>;
}

export interface QaConfig {
  environment?: string;
  statuses?: string[];
  passTo?: string[];
  verifiedLabel?: string;
  keepDays?: number;
  waitDays?: number;
  pageUrl?: string;
  testingStrategy?: string;
  casesRepo?: { repo: string; dir?: string };
  tester?: { mirror?: "none" | "assignee" };
}

export interface QaDeskConfig {
  tracker: { type?: "auto" | "jira-mcp" | "snapshot"; site: string; cloudId: string; projects?: string[]; snapshotDir?: string };
  code: { type: string; repos: string[]; linkedTickets?: string[]; deploys?: DeploySource };
  flags: { type: string; environments: Record<string, string>; repo?: string; repoFiles?: Record<string, string> };
  environments: Environment[];
  /** The production environment's name, when the config sets one */
  production?: string;
  testData?: { envs?: string[] };
  releases?: { fixVersions?: boolean; sampleHistory?: boolean };
  qa?: QaConfig;
  claude?: { bin?: string };
}

// ---------- connectors ----------

export interface ConnectorStatus {
  connector: string;
  connected: boolean;
  readOnly?: boolean;
  note?: string;
  error?: string;
  sites?: string[];
  repos?: string[];
  environments?: string[];
  missing?: string[];
}

export interface TrackerConnector {
  readonly name: string;
  readonly readOnly: boolean;
  status(): Promise<ConnectorStatus>;
  listTickets(project: string): Promise<Ticket[]>;
  getTicket(key: string): Promise<Ticket | null>;
  addComment(key: string, markdown: string): Promise<unknown>;
  transition(key: string, transitionName: string): Promise<unknown>;
  close?(): Promise<void>;
}

export interface LocateOptions {
  extraRepos?: string[];
  /** Linked tickets whose code counts as this ticket's */
  also?: string[];
}

export interface CodeConnector {
  readonly name: string;
  status(): Promise<ConnectorStatus>;
  locate(key: string, opts?: LocateOptions): Promise<CodeLocation>;
  deployments(repo: string, opts?: DeploySource): Promise<RepoDeploys>;
  includes: IncludesFn;
  readFile(repo: string, filePath: string, ref?: string): Promise<string>;
}

export interface FlagsConnector {
  readonly name: string;
  /** env -> payload file */
  readonly environments: Record<string, string>;
  status(): Promise<ConnectorStatus>;
  listFlags(): Promise<FlagRow[]>;
}

export interface Connectors {
  tracker: TrackerConnector;
  code: CodeConnector;
  flags: FlagsConnector;
  projects: string[];
}

/** A table in a test environment's database, for finding accounts (QAD-45). */
export interface TestDataTable {
  name: string;
  sql: string;
  rows: number;
}

export interface QueryResult {
  columns: string[];
  rows: unknown[][];
  truncated: boolean;
}

export interface TestDataConnector {
  schema(): TestDataTable[];
  query(sql: string, opts?: { limit?: number }): QueryResult;
}

/** The build-test-cases skill as it is sent to Claude: SKILL.md, the testing strategy, and the test-case JSON schema. */
export interface BuildTestCasesSkill {
  instructions: string;
  strategy: string;
  schema: Record<string, unknown>;
}

// ---------- the artifact's bundle (artifact/dist/data.json) ----------

export interface BundleTicket {
  ticket: Ticket;
  mismatches: MismatchAnalysis;
  deploy: DeployStatus | null;
  flags: { environments: string[]; relevant: RelevantFlag[] };
  code: { found: boolean; repos: RepoCode[] };
  testcases: { cases: TestCase[]; drafts: TestCase[] };
}

export interface Bundle {
  exportedAt: string;
  config: {
    projects: string[];
    jira: { site: string; cloudId: string };
    code: { repos: string[]; deploys: DeploySource; linkedTickets?: string[] };
    flags: { label: string; repo?: string; files?: Record<string, string> };
    // Read by the page but not written by artifact/build.mts today, so the page falls back to the last environment.
    production?: string;
    targetOrigins: string[];
    environments: Environment[];
    qa?: QaConfig;
    releases: { fixVersions?: boolean };
    testData: { envs: string[] };
  };
  skills: { buildTestCases: BuildTestCasesSkill; triage: string; e2e: string; accounts: string };
  tickets: BundleTicket[];
  /** Made-up release history for the public demo (config releases.sampleHistory); the page labels it "Sample" */
  sampleReleases?: ReleaseSnapshot[];
}

// ---------- Auto QA: page <-> extension <-> helper messages ----------

/** What Claude returns for a run, before it becomes a TestResult. status "error": Claude Code itself failed. */
export interface RunOutcome {
  status: "pass" | "fail" | "blocked" | "error";
  summary: string;
  checks?: { index: number; status: string; observed?: string }[];
  needsYou?: NeedsYou;
  costUsd?: number;
  /** API runs: requests as curl and responses */
  transcript?: string;
  /** How long the run took, set when it finishes */
  durationMs?: number;
}

/** The helper's "result" message: the outcome, plus the QA Desk test result for a test case run. */
export interface RunResultMessage extends RunOutcome {
  type: "result";
  runId: string;
  testResult?: TestResult;
}

export type HelperMessage =
  | { type: "pong"; version: string; claudeBin: string; pageOrigins: string[]; targetOrigins: string[] }
  | { type: "started"; runId: string; logPath: string }
  | { type: "log"; runId: string; line: string }
  | { type: "evidence"; runId: string; index: number; dataUrl: string }
  | { type: "handoff"; runId: string; step: number; detail: string; summary: string }
  | RunResultMessage
  | { type: "terminal-opened"; runId: string }
  | { type: "code-result"; reqId: string; ok: boolean; data?: unknown; error?: string }
  | { type: "error"; runId?: string | null; reqId?: string; message: string; preflight?: PreflightResult };

/** One pre-flight check (auto-qa/helper/preflight.mts). */
export interface PreflightCheck {
  id: string;
  label: string;
  status: "ok" | "warn" | "fail";
  detail: string;
  fix?: string;
  /** What this check stops when it fails or warns: "auto" (runs in Chrome), "code" (code checks), "evidence" (screenshots) */
  blocks: string[];
}

/** The helper's preflight() answer. */
export interface PreflightResult {
  ok: boolean;
  blocked: string[];
  checks: PreflightCheck[];
}
