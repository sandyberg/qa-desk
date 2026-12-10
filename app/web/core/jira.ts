// Shared by the page and the server (no Node or browser APIs).
// Turns Atlassian MCP issue rows (searchJiraIssuesUsingJql, view "evidence") into
// QA Desk's tracker-neutral Ticket shape. Every tracker connector returns Tickets.
//
// Ticket = {
//   key, summary, type, status, statusCategory ("todo" | "inprogress" | "done"),
//   priority, assignee, labels[], updated, url, description (markdown),
//   acceptanceCriteria[], comments[{ id, author, created, body }],
//   links: { repos[], prs[], envs{} }   // pulled from the description text
//   related: [{ key, how, summary, status }] // subtasks and linked tickets; `how` is "subtask" or the link's wording
// }
import type { FixVersion, RelatedTicket, StatusCategory, StatusChange, Ticket, TicketLinks } from "./types.ts";


const CATEGORY: Record<string, StatusCategory> = { "To Do": "todo", "In Progress": "inprogress", Done: "done" };

// The parts of an Atlassian MCP issue row QA Desk reads. Everything is optional: rows come from outside.
interface JiraLinkedIssue {
  key?: string;
  fields?: { summary?: string; status?: { name?: string } };
}
export interface JiraIssueFields {
  summary?: string;
  description?: unknown;
  issuetype?: { name?: string };
  status?: { name?: string; statusCategory?: { name?: string } };
  priority?: { name?: string } | null;
  assignee?: { displayName?: string } | null;
  labels?: unknown;
  fixVersions?: unknown;
  updated?: string;
  resolutiondate?: string | null;
  statuscategorychangedate?: string | null;
  comment?: { comments?: { id: string; author?: { displayName?: string }; created: string; body?: unknown }[] };
  subtasks?: unknown;
  issuelinks?: unknown;
}
export interface JiraIssue {
  key: string;
  fields?: JiraIssueFields;
  changelog?: { histories?: { created: string; items?: { field: string; fromString?: string | null; toString?: string | null }[] }[] };
}
type JiraFixVersion = string | { id?: string; name?: string; released?: boolean; releaseDate?: string };
type JiraIssueLink = { type?: { inward?: string; outward?: string }; inwardIssue?: JiraLinkedIssue; outwardIssue?: JiraLinkedIssue };

export function normalizeIssue(issue: JiraIssue, { site }: { site?: string | null } = {}): Ticket {
  const f: JiraIssueFields = issue.fields || {};
  const description = typeof f.description === "string" ? f.description : "";
  return {
    key: issue.key,
    summary: f.summary || "",
    type: f.issuetype?.name || "",
    status: f.status?.name || "",
    statusCategory: CATEGORY[f.status?.statusCategory?.name ?? ""] || "todo",
    priority: f.priority?.name || null,
    assignee: f.assignee?.displayName || null,
    labels: Array.isArray(f.labels) ? (f.labels as string[]) : [],
    // Jira fix versions, for teams that keep them (QAD-71). Releases come from the code either way.
    fixVersions: (Array.isArray(f.fixVersions) ? (f.fixVersions as JiraFixVersion[]) : []).map((v): FixVersion => (typeof v === "string" ? { name: v } : { id: v.id || null, name: v.name || "", released: !!v.released, releaseDate: v.releaseDate || null })).filter((v) => v.name),
    updated: f.updated || null,
    closedAt: (CATEGORY[f.status?.statusCategory?.name ?? ""] === "done" && (f.resolutiondate || f.statuscategorychangedate)) || null,
    url: site ? `https://${site}/browse/${issue.key}` : null,
    description,
    acceptanceCriteria: parseAcceptanceCriteria(description),
    comments: (f.comment?.comments || []).map((c) => ({
      id: c.id,
      author: c.author?.displayName || "Unknown",
      created: c.created,
      body: typeof c.body === "string" ? c.body : "",
    })),
    links: parseLinks(description),
    related: relatedTickets(f),
    // Status changes, oldest first: when it entered each status (QAD-68: how long it has waited in QA).
    statusHistory: (issue.changelog?.histories || []).flatMap((h) => (h.items || []).filter((i) => i.field === "status").map((i) => ({ at: h.created, from: i.fromString || "", to: i.toString || "" }))).sort((a, b) => String(a.at).localeCompare(String(b.at))),
  };
}

// Subtasks and Jira issue links, worded from this ticket's side ("is implemented by KAN-7").
function relatedTickets(f: JiraIssueFields): RelatedTicket[] {
  const one = (i: JiraLinkedIssue | undefined, how: string) => i?.key && { key: i.key, how, summary: i.fields?.summary || "", status: i.fields?.status?.name || "" };
  return [
    ...(Array.isArray(f.subtasks) ? (f.subtasks as JiraLinkedIssue[]) : []).map((s) => one(s, "subtask")),
    ...(Array.isArray(f.issuelinks) ? (f.issuelinks as JiraIssueLink[]) : []).map((l) => (l.outwardIssue ? one(l.outwardIssue, l.type?.outward || "relates to") : one(l.inwardIssue, l.type?.inward || "relates to"))),
  ].filter((r): r is RelatedTicket => !!r);
}

// QAD-39: linked tickets whose commits count as this ticket's code. Teams name their own link types in config
// (code.linkedTickets); a plain "relates to" or "blocks" link doesn't carry code.
export const CODE_LINKS: string[] = ["subtask", "implements", "is implemented by", "split to", "split from"];
export const codeKeys = (ticket: Pick<Ticket, "key"> & { related?: RelatedTicket[] }, kinds: string[] = CODE_LINKS): string[] => [...new Set((ticket.related || []).filter((r) => kinds.map((k) => k.toLowerCase()).includes(r.how.toLowerCase())).map((r) => r.key))].filter((k) => k !== ticket.key).slice(0, 10);

/** When the ticket last entered its current status, and how many times it has entered `statuses` (e.g. the QA ones). */
export function statusSince(ticket: Pick<Ticket, "status"> & { statusHistory?: StatusChange[] }, statuses: string[] = []): { since: string | null; entries: number } {
  const h = ticket.statusHistory || [], want = statuses.map((s) => s.toLowerCase());
  const last = [...h].reverse().find((x) => x.to === ticket.status);
  return { since: last?.at || null, entries: h.filter((x) => want.includes(x.to.toLowerCase())).length };
}

// Numbered or bulleted items under a heading/bold line containing "acceptance criteria".
export function parseAcceptanceCriteria(md: string): string[] {
  const lines = md.split("\n");
  const start = lines.findIndex((l) => /acceptance criteria/i.test(l));
  if (start < 0) return [];
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i]!.trim();
    if (!l) {
      if (out.length) {
        // A blank line after items ends the list unless another item follows.
        const next = lines.slice(i + 1).find((x) => x.trim());
        if (!next || !/^(\d+\.|[-*])\s/.test(next.trim())) break;
      }
      continue;
    }
    const m = l.match(/^(?:\d+\.|[-*])\s+(.*)$/);
    if (m) out.push(m[1]!);
    else if (out.length) break;
  }
  return out;
}

export function parseLinks(md: string): TicketLinks {
  const repos = [...new Set([...md.matchAll(/https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?=[/\s)`]|$)/g)].map((m) => m[1]!))];
  const prs = [...md.matchAll(/https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/g)].map((m) => ({ repo: m[1]!, number: Number(m[2]) }));
  const envs: Record<string, string> = {};
  // "**Test env:** url", "**UAT:** url", "**Dev env:** url", "**Prod:** url" -> { test|uat|dev|prod: url }.
  // Hosts map these names to their own environments (config aliases).
  for (const m of md.matchAll(/\*\*(Dev|Test|UAT|QA|Staging|Prod|Production)(?: env(?:ironment)?)?(?::\*\*|\*\*:)\s*(https?:\/\/\S+)/gi)) {
    envs[m[1]!.toLowerCase()] = m[2]!;
  }
  return { repos, prs, envs };
}

export const ISSUE_FIELDS = ["summary", "status", "issuetype", "parent", "description", "labels", "comment", "updated", "assignee", "priority", "resolutiondate", "statuscategorychangedate", "changelog", "fixVersions", "issuelinks", "subtasks"];

// Open tickets, plus tickets closed in the last `days` days (QA Desk keeps their record that long).
export const recentJql = (projects: string[], days = 90): string => `project in (${projects.join(",")}) AND (statusCategory != Done OR statusCategoryChangedDate >= -${days}d) ORDER BY updated DESC`;

export const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,19}$/;
export const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,19}-\d{1,9}$/;
