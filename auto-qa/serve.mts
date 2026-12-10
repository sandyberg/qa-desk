#!/usr/bin/env node
// Static server for the Auto QA test page and demo target. Local only.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "test-page");
const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || 4173);
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };

http
  .createServer((req, res) => {
    let rel = decodeURIComponent(new URL(String(req.url), `http://${HOST}`).pathname);
    if (rel.endsWith("/")) rel += "index.html";
    const file = path.join(ROOT, path.normalize(rel));
    if (!file.startsWith(ROOT + path.sep)) return res.writeHead(403).end();
    fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" }).end(data);
    });
  })
  .listen(PORT, HOST, () => console.log(`Auto QA test page: http://${HOST}:${PORT}/`));
