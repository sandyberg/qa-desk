// The ticket's changed files, read through the server's code connector (gh). Shared logic: web/core/code.ts.
import { filesToRead, readFiles } from "../../web/core/code.ts";
import { codeKeys } from "../../web/core/jira.ts";
import type { CodeConnector, SourceFile, Ticket } from "../../web/core/types.ts";

export async function readTicketFiles(ticket: Ticket, code: Pick<CodeConnector, "locate" | "readFile">): Promise<SourceFile[]> {
  const located = await code.locate(ticket.key, { extraRepos: ticket.links.repos, also: codeKeys(ticket) });
  return readFiles(filesToRead(located), (repo, file, ref) => code.readFile(repo, file, ref));
}
