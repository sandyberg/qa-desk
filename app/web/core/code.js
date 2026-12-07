// Which of a ticket's changed files to read, and at which ref. Shared by the page and the server.
// `located` is a code connector's locate() result: { repos: [{ repo, prs, files: [{ filename, status, viaPr }] }] }.
export const SOURCE_EXT = /\.(m?[jt]sx?|html|vue|svelte|py|rb|go|java|kt|swift|json)$/i;
export const TEST_FILE = /(^|\/)(test|tests|__tests__|spec)\/|\.(test|spec)\.[a-z]+$/i;

export function filesToRead(located) {
  const out = [];
  for (const r of (located?.repos || []).filter((r) => !r.error)) {
    const openPrs = new Map((r.prs || []).filter((p) => p.state === "OPEN").map((p) => [p.number, p.headRefName]));
    for (const f of (r.files || []).filter((f) => f.status !== "removed" && SOURCE_EXT.test(f.filename))) {
      out.push({ repo: r.repo, filename: f.filename, ref: f.viaPr ? openPrs.get(f.viaPr) || "HEAD" : "HEAD", test: TEST_FILE.test(f.filename) });
    }
  }
  return out;
}

/** Read every file with `read(repo, path, ref)`; files that are gone at that ref are skipped. */
export async function readFiles(list, read) {
  const out = await Promise.all(list.map(async (f) => {
    try {
      return { ...f, source: await read(f.repo, f.filename, f.ref) };
    } catch {
      return null;
    }
  }));
  return out.filter(Boolean);
}
