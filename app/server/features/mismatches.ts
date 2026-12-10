// Server side of QAD-17: read the ticket's changed files with the code connector, then analyze (web/core/mismatches.ts).
import { analyzeMismatches } from "../../web/core/mismatches.ts";
import { readTicketFiles } from "./ticket-files.ts";
import type { CodeConnector, MismatchAnalysis, Ticket } from "../../web/core/types.ts";
export { extractFacts, stripComments, templateMatchers } from "../../web/core/mismatches.ts";

export async function ticketMismatches(ticket: Ticket, { code }: { code: Pick<CodeConnector, "locate" | "readFile"> }): Promise<MismatchAnalysis> {
  return analyzeMismatches(ticket, await readTicketFiles(ticket, code));
}
