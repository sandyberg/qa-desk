// Which of a ticket's changed files to read, and at which ref. Shared by the page and the server.
// `located` is a code connector's locate() result: { repos: [{ repo, prs, files: [{ filename, status, viaPr }] }] }.
import type { CodeLocation, FileToRead, SourceFile } from "./types.ts";

export const SOURCE_EXT = /\.(m?[jt]sx?|html|vue|svelte|py|rb|go|java|kt|swift|json)$/i;
export const TEST_FILE = /(^|\/)(test|tests|__tests__|spec)\/|\.(test|spec)\.[a-z]+$/i;

export function filesToRead(located: CodeLocation | null | undefined): FileToRead[] {
  const out: FileToRead[] = [];
  for (const r of (located?.repos || []).filter((r) => !r.error)) {
    const openPrs = new Map((r.prs || []).filter((p) => p.state === "OPEN").map((p) => [p.number, p.headRefName]));
    for (const f of (r.files || []).filter((f) => f.status !== "removed" && SOURCE_EXT.test(f.filename))) {
      out.push({ repo: r.repo, filename: f.filename, ref: f.viaPr ? openPrs.get(f.viaPr) || "HEAD" : "HEAD", test: TEST_FILE.test(f.filename) });
    }
  }
  return out;
}

/** Read every file with `read(repo, path, ref)`; files that are gone at that ref are skipped. */
export async function readFiles(list: FileToRead[], read: (repo: string, path: string, ref: string) => Promise<string>): Promise<SourceFile[]> {
  const out = await Promise.all(list.map(async (f): Promise<SourceFile | null> => {
    try {
      return { ...f, source: await read(f.repo, f.filename, f.ref) };
    } catch {
      return null;
    }
  }));
  return out.filter((f): f is SourceFile => f !== null);
}
