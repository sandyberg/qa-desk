// Server side of QAD-17: read the ticket's changed files with the code connector, then analyze (web/core/mismatches.js).
import { analyzeMismatches } from "../../web/core/mismatches.js";
import { readTicketFiles } from "./ticket-files.mjs";
export { extractFacts, stripComments, templateMatchers } from "../../web/core/mismatches.js";

export async function ticketMismatches(ticket, { code }) {
  return analyzeMismatches(ticket, await readTicketFiles(ticket, code));
}
