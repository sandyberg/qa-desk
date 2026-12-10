// QAD-58: command-line test cases (kind "cli"). A case names a command the tester allowed on their own computer
// (auto-qa/config/commands.json) and adds arguments; it can't write a command line. The helper runs it in a fresh copy
// of the command's repo. Shared by the page and the helper: plain JavaScript, no Node or browser APIs.
import type { CaseCommand, CheckExpect, TestCase } from "./types.ts";
import type { RuleVerdict } from "./api.ts";

/** One allowed command in auto-qa/config/commands.json. */
export interface CommandDef {
  repo: string;
  argv: string[];
  setup?: string[];
  timeoutSec?: number;
  args?: { max?: number; pattern?: string };
  label?: string;
}
export type Commands = Record<string, CommandDef>;

/** How a command ended: its output and exit code, or why it didn't run. */
export interface CliResult {
  output: string;
  exitCode?: number | null;
  error?: string | null;
}


export const MAX_OUTPUT = 64 * 1024;
export const isCli = (tc: Partial<TestCase> | null | undefined): tc is TestCase & { kind: "cli"; command: CaseCommand } => tc?.kind === "cli" && typeof tc.command?.name === "string";

const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
// An argument is one plain word: a file path, a test name pattern, key=value. Nothing that starts with "-" (no flags
// the tester didn't allow), no shell characters (the helper doesn't use a shell anyway).
const ARG = /^[\w./:@=+,][\w./:@=+, -]{0,119}$/;

/** What's wrong with a case's command for this computer's commands, or null. */
export function checkCommand(input: unknown, commands: Commands = {}): string | null {
  if (!input || typeof input !== "object") return "No command";
  const cmd = input as { name?: unknown; args?: unknown; ref?: unknown };
  if (!NAME.test(String(cmd.name))) return "Command name must be lowercase letters, digits and dashes";
  const def = commands[cmd.name as string];
  if (!def) return `"${cmd.name}" isn't a command this computer allows (auto-qa/config/commands.json)`;
  const args: unknown = cmd.args ?? [];
  if (!Array.isArray(args)) return "args must be a list";
  const max = def.args?.max ?? 0;
  if (args.length > max) return `"${cmd.name}" takes at most ${max} argument${max === 1 ? "" : "s"}`;
  const pattern = def.args?.pattern ? new RegExp(def.args.pattern) : null;
  for (const a of args) {
    if (typeof a !== "string" || !ARG.test(a) || a.split("/").includes("..")) return `Argument not allowed: ${String(a).slice(0, 60)}`;
    if (pattern && !pattern.test(a)) return `Argument doesn't fit "${cmd.name}": ${a.slice(0, 60)}`;
  }
  if (cmd.ref != null && !/^[\w./-]{1,100}$/.test(String(cmd.ref))) return "ref must be a branch, tag or commit";
  return null;
}

/** The argv the helper runs: the allowed command, then the case's arguments. */
export const argvFor = (def: CommandDef, cmd: CaseCommand): string[] => [...def.argv, ...(cmd.args || [])];

const quote = (a: string) => (/^[\w./:@=+,-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`);
/** The command as a person would type it, for the page and the transcript. */
export const shellLine = (argv: string[]): string => "$ " + argv.map(quote).join(" ");

/** The evidence: what ran, where, its output and how it ended. */
export function cliTranscript({ argv, repo, ref, output, exitCode, ms, error }: { argv: string[]; repo: string; ref?: string | null; output: string; exitCode?: number | null; ms: number; error?: string | null }): string {
  return [
    `# in a fresh copy of ${repo}${ref ? ` at ${ref}` : ""}`,
    shellLine(argv),
    error ? `(didn't run: ${error})` : output.trimEnd(),
    error ? "" : `→ exit ${exitCode} (${(ms / 1000).toFixed(1)} s)`,
  ].filter((x) => x !== "").join("\n");
}

const show = (v: unknown) => JSON.stringify(v);
/** A check's rule on a command's result: {status, observed}, or null when the check has no rule. */
export function judgeCli(expect: CheckExpect | null | undefined, res: CliResult | null | undefined): RuleVerdict | null {
  if (!expect) return null;
  if (!res || res.error) return { status: "fail", observed: res?.error || "the command didn't run" };
  const fails: string[] = [], saw: string[] = [];
  if (expect.exitCode != null) {
    saw.push(`exit ${res.exitCode}`);
    if (res.exitCode !== expect.exitCode) fails.push(`expected exit ${expect.exitCode}`);
  }
  for (const s of ([] as string[]).concat(expect.outputContains ?? [])) {
    const has = res.output.includes(s);
    saw.push(`output ${has ? "contains" : "doesn't contain"} ${show(s)}`);
    if (!has) fails.push(`expected the output to contain ${show(s)}`);
  }
  for (const s of ([] as string[]).concat(expect.outputLacks ?? [])) {
    const has = res.output.includes(s);
    saw.push(`output ${has ? "contains" : "doesn't contain"} ${show(s)}`);
    if (has) fails.push(`expected the output not to contain ${show(s)}`);
  }
  if (!saw.length) return null;
  return { status: fails.length ? "fail" : "pass", observed: `${saw.join("; ")}${fails.length ? ` (${fails.join("; ")})` : ""}` };
}
