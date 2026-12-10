// Serves the built artifact (artifact/dist) with a stand-in for claude.ai and Jira, so QA Desk can be tested in a
// normal Chrome tab: by hand, by headless screenshots, or by Auto QA itself (http://127.0.0.1:4203 is an allowed
// target in auto-qa/config/allowed-urls.json). Nothing here talks to real Jira; Jira calls are logged in the page
// (window.__calls). The real helper is started only for run history and saved screenshots.
//   node artifact/build.mts && node app/dogfood/serve.ts     then open http://127.0.0.1:4203/?helper=1
// ?scenario=<name> plays a scripted walk-through (see stand-in.js); ?helper=1 pretends the extension is installed.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { HelperMessage } from "../web/core/types.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.ROOT || path.resolve(HERE, "../../artifact/dist");
const PORT = Number(process.env.PORT || 4203);
const STAND_IN = process.argv[2] || path.join(HERE, "stand-in.js");

const H = spawn("node", [path.resolve(HERE, "../../auto-qa/helper/qa-helper.mts")], { stdio: ["pipe", "pipe", "inherit"] });
// The helper's answers to the code requests below, matched by reqId.
type HelperReply = HelperMessage & { reqId?: string };
const waiting = new Map<string | undefined, (m: HelperReply) => void>();
let hb = Buffer.alloc(0);
H.stdout.on("data", (c: Buffer) => {
  hb = Buffer.concat([hb, c]);
  while (hb.length >= 4) {
    const n = hb.readUInt32LE(0);
    if (hb.length < 4 + n) break;
    const m: HelperReply = JSON.parse(String(hb.subarray(4, 4 + n)));
    hb = hb.subarray(4 + n);
    waiting.get(m.reqId)?.(m);
    waiting.delete(m.reqId);
  }
});
const helperCall = (m: { reqId?: string; op?: string }) =>
  new Promise<HelperReply>((res) => {
    waiting.set(m.reqId, res);
    const b = Buffer.from(JSON.stringify({ ...m, pageOrigin: "http://127.0.0.1:4200" }));
    const hd = Buffer.alloc(4);
    hd.writeUInt32LE(b.length);
    H.stdin.write(Buffer.concat([hd, b]));
  });

const TYPES: Record<string, string> = { ".html": "text/html", ".json": "application/json", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg" };
http
  .createServer((q, r) => {
    const u = new URL(q.url!, "http://x");
    if (u.pathname === "/__code") {
      // only the read-only ops the page needs from the helper here
      let b = "";
      q.on("data", (c) => (b += c));
      q.on("end", async () => {
        const m: { reqId?: string; op: string } = JSON.parse(b);
        if (!["history", "evidence-file", "testdata-schema", "testdata-query"].includes(m.op)) { r.writeHead(403); return r.end("{}"); }
        r.writeHead(200, { "content-type": "application/json" });
        r.end(JSON.stringify(await helperCall(m)));
      });
      return;
    }
    if (u.pathname === "/__fake.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(fs.readFileSync(STAND_IN)); }
    const p = path.join(ROOT, path.normalize(u.pathname.replace(/\/$/, "/index.html")));
    if (!p.startsWith(ROOT) || !fs.existsSync(p)) { r.writeHead(404); return r.end("{}"); }
    let body: Buffer | string = fs.readFileSync(p);
    if (p.endsWith("index.html")) body = String(body).replace("<head>", '<head><script src="/__fake.js"></script>');
    r.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" });
    r.end(body);
  })
  .listen(PORT, "127.0.0.1", () => console.log(`QA Desk with a stand-in Jira: http://127.0.0.1:${PORT}/?helper=1`));
