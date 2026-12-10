// Types for the page (main.ts): the claude.ai artifact runtime it asks for, the shapes it keeps in its state, and the
// messages it trades with the extension. Types only: nothing here exists at run time.
import type { AccountPlan, AccountPick, AccountQueryResult } from "./core/accounts.ts";
import type { Triage, TriageDecision } from "./core/triage.ts";
import type { Bundle, Ticket, TestCase, TestResult, CheckStatus, Runner, MismatchAnalysis, RelevantFlag, CodeLocation, DeployStatus, DeploysByRepo, FlagRow, SourceFile, PreflightResult, HelperMessage } from "./core/types.ts";

// ---------- the claude.ai artifact runtime (window.claude) ----------
// Every call can fail with an error carrying a `code` (approval_required, not_granted, rate_limited, …).

export type RuntimeError = Error & { code?: string };

export interface DocSnapshot<T> {
  id: string;
  data(): T;
}
export interface QuerySnapshot<T> {
  docs: DocSnapshot<T>[];
}
export interface DocRef<T> {
  set(value: T): Promise<unknown>;
  delete(): Promise<unknown>;
}
/** A collection in the artifact's shared `db`. T is what QA Desk itself writes there. */
export interface Collection<T> {
  doc(id: string): DocRef<T>;
  onSnapshot(next: (snap: QuerySnapshot<T>) => void, error: (e: RuntimeError) => void): unknown;
}
export interface DbCap {
  collection<T>(path: string): Collection<T>;
}
export interface UserCap {
  id(): Promise<string | null>;
  profiles?(ids: string[]): Promise<Record<string, { name?: string } | undefined> | null>;
}
/** The viewer's MCP connectors (QA Desk uses the Atlassian one). Answers are untrusted: their shape is checked. */
export interface McpEvent {
  type: string;
  error?: { code?: string };
  result?: { payload?: unknown; cache?: { storedAt?: number | string } };
}
export interface McpCap {
  watchTool(server: string, tool: string, args: Record<string, unknown>, onEvent: (ev: McpEvent) => void, opts: { refetchInterval: number }): unknown;
  callTool(server: string, tool: string, args: Record<string, unknown>): Promise<{ payload?: unknown } | null | undefined>;
  invalidate?(server: string): Promise<unknown> | undefined;
}
export interface SampleOptions {
  modelTier: string;
}
/** Asking Claude. Older runtimes have no .json. */
export interface SampleCap {
  (prompt: string, opts: SampleOptions): Promise<{ text: string }>;
  json?(prompt: string, opts: SampleOptions): Promise<unknown>;
}
export interface AssetsCap {
  upload(blob: Blob): Promise<{ url?: string; id: string }>;
}

declare global {
  interface Window {
    claude?: { use?(name: string): Promise<unknown> };
  }
}

// ---------- what the page keeps per ticket ----------

export interface UserData {
  drafts: TestCase[];
  discarded: string[];
}

/** Where a ticket's code check came from: the bundled snapshot, this computer just now, or a teammate's. */
export interface CheckSource {
  kind: "snapshot" | "live" | "team" | "none";
  at?: string;
  by?: string | null;
}

export type TicketFlags = { environments: string[]; relevant: RelevantFlag[] };

export interface TicketData {
  ticket: Ticket;
  mismatches: MismatchAnalysis | null;
  flags: TicketFlags | null;
  code: CodeLocation | null;
  deploy: DeployStatus | null;
  baseCases: TestCase[];
  user: UserData;
  source: CheckSource;
  files?: SourceFile[];
  codeError?: string | null;
}

export type Decision = TriageDecision;

/** What a tester decided a failed run means, saved with the run. */
export interface Recorded {
  decision: Decision;
  note: string;
  at: string;
  who: string | null;
}

/** A result as the page stores it: every one has a runId, and failures get a decision. */
export type PageResult = TestResult & { runId: string; recorded?: Recorded };

/** "I'll test this": who claimed a ticket, and what they're running now. */
export interface Claim {
  by: string;
  at: string;
  jiraId?: string;
  name?: string | null;
  doing?: string;
}

export interface SharedCase {
  case: TestCase;
  by: string | null;
  at: string;
}

/** A team code check (the `code` collection). */
export interface SharedCode {
  mismatches: MismatchAnalysis | null;
  flags: TicketFlags;
  code: CodeLocation | null;
  deploy: DeployStatus | null;
  at: string;
  by: string | null;
}

// ---------- runs ----------

export type RunMode = "guided" | "auto";

export interface QueueItem {
  key: string;
  caseId: string;
  mode: RunMode;
  env: string;
}

export interface ActiveRun extends QueueItem {
  runId: string;
  log: string[];
  phase: "starting" | "running";
  tc: TestCase;
  handoff?: { step: number; detail: string };
}

export interface JudgeCheck {
  status: CheckStatus | null;
  note: string;
  observed: string;
  evidence: string | null;
}

/** A tester marking each check of one case. */
export interface Judge {
  key: string;
  runId: string;
  env: string;
  runner: Runner;
  transcript?: string;
  checks: JudgeCheck[];
}

export interface BugDraft {
  summary: string;
  description: string;
  /** Claude's draft may leave it out; the form then shows Highest */
  priority?: string;
}

/** Claude's triage of the failure: asking, failed, or its checked answer. */
export type TriageState = Partial<Triage> & { running?: boolean; error?: string; confidence?: string };

/** The failure drawer: one failed or blocked run, what Claude thinks it means, and what goes to Jira. */
export interface FailRun {
  key: string;
  tc: TestCase;
  result: PageResult;
  comment: string;
  triage?: TriageState;
  decision?: Decision;
  edited?: boolean;
  bug?: BugDraft;
  existing?: string | null;
  fileNew?: boolean;
  posted?: string;
}

// ---------- Claude helpers on a case ----------

/** "Find an account": running, failed, or the accounts found with how QA Desk checked. */
export interface AcctState extends Partial<AccountPick> {
  env: string;
  running?: string;
  error?: string;
  plan?: AccountPlan;
  results?: AccountQueryResult[];
}

export interface SpecState {
  running?: boolean;
  code?: string;
  error?: string;
}

export interface GenState {
  running?: boolean;
  error?: string;
  result?: { n: number; summary: string; dropped: number; noCode: boolean };
}

export interface AskState {
  q?: string;
  running?: boolean;
  explain?: boolean;
  answer?: string;
  error?: string;
}

export interface TrackerOpts {
  label: boolean;
  move: boolean;
  comment: boolean;
  text?: string;
  posted?: string;
}

export interface FixVersionState {
  pick: string;
  confirm?: boolean;
  error?: string | null;
}

// ---------- Jira answers (untrusted: every field may be missing) ----------

export interface Transition {
  id: string;
  name: string;
  to?: { name?: string; statusCategory?: { key?: string } };
}
export interface JiraUser {
  accountId: string;
  displayName: string;
  active?: boolean;
}
/** searchJiraIssuesUsingJql's answer: the issues are checked to be an array before use. */
export type IssuesPayload = { data?: { issues?: unknown }; issues?: unknown } | null | undefined;
export interface Person {
  id: string;
  name: string;
}

// ---------- connections ----------

export interface JiraState {
  state: "snapshot" | "connecting" | "live";
  why?: string;
  ask?: boolean;
  at?: number | string;
  stale?: boolean;
}
export interface ExtState {
  state: "checking" | "found" | "missing" | "helper" | "unpaired" | "pairing" | "unpairable" | "nohelper";
  why?: string;
  approved?: boolean;
}
export interface CodeState {
  state: "loading" | "error" | "live";
  why?: string;
  at?: string;
}

/** The Auto QA tab's filters. */
export interface ReviewFilter {
  proj: string;
  status: string;
  verdict: string;
}
export interface ReviewItem {
  key: string;
  d: TicketData;
  tc: TestCase;
  status: string;
  verdict: string | null;
  res: PageResult | null | undefined;
  project: string;
}

export interface PageState {
  bundle: Bundle | null;
  tickets: string[];
  d: Record<string, TicketData>;
  key: string | null;
  jira: JiraState;
  store: "browser" | "team";
  ext: ExtState;
  code: CodeState | null;
  runs: PageResult[];
  sharedCases: Record<string, SharedCase>;
  sharedCode: Record<string, SharedCode>;
  uid: string | null;
  names: Record<string, string>;
  /** Jira account id; undefined until asked, null when Jira didn't say */
  me?: string | null;
  meName?: string | null;
  fv: Record<string, FixVersionState>;
  /** null: the repo couldn't be read */
  repoCases: Record<string, TestCase[] | null>;
  repoSave: Record<string, boolean>;
  pw: Record<string, SpecState>;
  acct: Record<string, AcctState>;
  gen: Record<string, GenState>;
  run: FailRun | null;
  transitions: Record<string, Transition[]>;
  assignable: Person[] | null;
  view: "testing" | "review" | "releases";
  filter: string | null;
  q: string;
  env: Record<string, string>;
  open: Record<string, boolean>;
  active: ActiveRun | null;
  queue: QueueItem[];
  judge: Record<string, Judge>;
  pending: PageResult[];
  /** runId -> check number -> screenshot data URL */
  evidence: Record<string, Record<number, string>>;
  stopped: Record<string, string>;
  caseOpen: Record<string, boolean>;
  ask: Record<string, AskState>;
  tracker: Record<string, TrackerOpts>;
  testing: Record<string, Claim>;
  takeAsk: { key: string; label: string; fn: () => void } | null;
  rf: ReviewFilter;
  assets: AssetsCap | null;
  // Set once the runtime or the helper answers:
  sample?: SampleCap | null;
  user?: UserCap | null;
  mcp?: McpCap;
  teamReady?: boolean;
  storeWhy?: string;
  flagTable?: FlagRow[];
  flagEnvs?: string[];
  deploys?: DeploysByRepo;
  pre?: PreflightResult | null;
  // View state:
  att?: string | null;
  listOpen?: boolean;
  /** Releases tab: the release the readiness chart shows ("next" or repo@sha) */
  relPick?: string;
  showIntro?: boolean;
  glance?: Record<string, string | null | undefined>;
  cmtOpen?: Record<string, boolean>;
  cdraft?: Record<string, string>;
  cposting?: string | null;
  qf?: string | null;
  runnable?: QueueItem[];
  smokeOpen?: boolean;
  smokeDone?: Record<string, boolean>;
  smokeText?: boolean;
}

// ---------- the extension ----------

/** Messages the page posts to the extension's content script. */
export type PageMessage =
  | { type: "hello" }
  | { type: "bridge-hello" }
  | { type: "pair-request"; title: string }
  | { type: "code"; reqId: string; op: string; [arg: string]: unknown }
  | { type: "run"; runId: string; mode: RunMode; environment: string; targetUrl: string | null; testCase: TestCase; showTerminal: boolean }
  | { type: "continue" | "cancel"; runId: string }
  | { type: "open-terminal"; runId: string | undefined };

/**
 * A message from the extension: the helper's (HelperMessage) or the extension's own. One flat shape, since the page
 * reads fields by `type`; each field is there only for the types that carry it.
 */
export interface ExtMessage {
  source: "qadesk-extension";
  type: HelperMessage["type"] | "extension-ready" | "bridge-status" | "paired" | "pair-declined" | "helper-disconnected";
  runId?: string | null;
  reqId?: string;
  ok?: boolean;
  data?: unknown;
  error?: string;
  message?: string;
  // bridge-status
  kind?: "local" | "artifact" | "unknown";
  approved?: boolean;
  why?: string | null;
  // log / evidence / handoff / result
  line?: string;
  index?: number;
  dataUrl?: string;
  step?: number;
  detail?: string;
  summary?: string;
  testResult?: TestResult;
}

/** One saved run from the helper's history, with the check numbers that have a screenshot. */
export type HistoryEntry = PageResult & { shots?: number[] };
