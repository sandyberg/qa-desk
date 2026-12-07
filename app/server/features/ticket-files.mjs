// The ticket's changed files, read through the server's code connector (gh). Shared logic: web/core/code.js.
import { filesToRead, readFiles } from "../../web/core/code.js";
import { codeKeys } from "../../web/core/jira.js";

export async function readTicketFiles(ticket, code) {
  const located = await code.locate(ticket.key, { extraRepos: ticket.links.repos, also: codeKeys(ticket) });
  return readFiles(filesToRead(located), (repo, file, ref) => code.readFile(repo, file, ref));
}
