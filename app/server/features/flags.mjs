// Server side of QAD-18: read the ticket's files and the flag payloads, then analyze (web/core/flags.js).
import { analyzeFlags } from "../../web/core/flags.js";
import { readTicketFiles } from "./ticket-files.mjs";

export async function ticketFlags(ticket, { flags, code }) {
  const all = await flags.listFlags();
  let files = [];
  let codeError = null;
  try {
    files = await readTicketFiles(ticket, code);
  } catch (e) {
    codeError = e.message;
  }
  return analyzeFlags(ticket, all, Object.keys(flags.environments), files, codeError);
}
