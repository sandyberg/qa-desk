// Bundles the page's code (web/main.ts and web/core/) into one browser module, app.js, which web/index.html loads.
// Used by the dev server (built per request, so an edit shows on reload) and by artifact/build.mts (written to dist/).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "web");
export const ENTRY = path.join(WEB_DIR, "main.ts");

/** The bundled page code as text. */
export async function bundleWeb(): Promise<string> {
  const r = await build({
    entryPoints: [ENTRY],
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "esnext", // no syntax lowering: the page runs as written,
    write: false,
    sourcemap: false,
    minify: false,
    charset: "utf8",
    logLevel: "silent",
  });
  const out = r.outputFiles[0];
  if (!out) throw new Error("esbuild produced no output");
  return out.text;
}

// node scripts/bundle-web.ts [outfile]: write it (default: stdout), e.g. to check the bundle by hand.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const js = await bundleWeb();
  if (process.argv[2]) (await import("node:fs")).writeFileSync(process.argv[2], js);
  else process.stdout.write(js);
}
