#!/usr/bin/env node
/**
 * Serves a Vite `BASE_PATH=/…/` build the way GitHub Pages does: files live under the
 * base path on the host. `vite preview` keeps assets at the server root instead, so
 * `/agent-council/manifest.webmanifest` would SPA-fallback to HTML there.
 *
 * Usage: node scripts/serve-under-base.mjs <outDir> <basePath> <port>
 * Example: node scripts/serve-under-base.mjs dist-pages /agent-council 4184
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const outDir = path.resolve(process.argv[2] ?? "dist-pages");
const basePath = `/${String(process.argv[3] ?? "/agent-council").replace(/^\/+|\/+$/g, "")}`;
const port = Number(process.argv[4] ?? 4184);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
  ".json": "application/json",
};

function send(res, status, body, type) {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-cache" });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === basePath) {
    res.writeHead(302, { Location: `${basePath}/` });
    res.end();
    return;
  }
  if (!pathname.startsWith(`${basePath}/`)) {
    send(res, 404, "Not found", "text/plain; charset=utf-8");
    return;
  }
  const rel = pathname.slice(basePath.length + 1) || "index.html";
  const file = path.normalize(path.join(outDir, rel));
  if (!file.startsWith(outDir)) {
    send(res, 403, "Forbidden", "text/plain; charset=utf-8");
    return;
  }
  fs.readFile(file, (error, data) => {
    if (error) {
      // SPA-style fallback for in-app navigations only; keep real 404 for missing assets.
      if (!path.extname(rel)) {
        fs.readFile(path.join(outDir, "index.html"), (fallbackError, html) => {
          if (fallbackError) send(res, 404, "Not found", "text/plain; charset=utf-8");
          else send(res, 200, html, TYPES[".html"]);
        });
        return;
      }
      send(res, 404, "Not found", "text/plain; charset=utf-8");
      return;
    }
    send(res, 200, data, TYPES[path.extname(file)] ?? "application/octet-stream");
  });
});

server.listen(port, "127.0.0.1", () => {
  const here = path.relative(path.dirname(fileURLToPath(import.meta.url)), outDir) || outDir;
  console.log(`serving ${here} at http://127.0.0.1:${port}${basePath}/`);
});
