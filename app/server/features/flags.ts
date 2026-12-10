// Server side of QAD-18: read the ticket's files and the flag payloads, then analyze (web/core/flags.ts).
import { analyzeFlags } from "../../web/core/flags.ts";
import { readTicketFiles } from "./ticket-files.ts";
import type { CodeConnector, FlagAnalysis, FlagsConnector, SourceFile, Ticket } from "../../web/core/types.ts";

export async function ticketFlags(ticket: Ticket, { flags, code }: { flags: Pick<FlagsConnector, "listFlags" | "environments">; code: Pick<CodeConnector, "locate" | "readFile"> }): Promise<FlagAnalysis> {
  const all = await flags.listFlags();
  let files: SourceFile[] = [];
  let codeError: string | null = null;
  try {
    files = await readTicketFiles(ticket, code);
  } catch (e) {
    codeError = (e as Error).message;
  }
  return analyzeFlags(ticket, all, Object.keys(flags.environments), files, codeError);
}
