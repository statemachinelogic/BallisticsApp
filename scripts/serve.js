import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const host = "127.0.0.1";
const port = Number(process.env.PORT || 8080);

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
};

const allowedRoots = [
  path.join(root, "index.html"),
  path.join(root, "css"),
  path.join(root, "js"),
  path.join(root, "engine"),
  path.join(root, "icons"),
  path.join(root, "sw.js"),
  path.join(root, "manifest.webmanifest"),
  path.join(root, "favicon.ico"),
];

const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://api.open-meteo.com https://geocoding-api.open-meteo.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

function isAllowed(file) {
  return allowedRoots.some((allowed) => file === allowed || file.startsWith(allowed + path.sep));
}

const server = http.createServer((req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url || "/", `http://${host}`).pathname);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad request");
    return;
  }
  let rel = pathname;
  if (rel === "/") rel = "/index.html";
  if (rel === "/favicon.ico") rel = "/icons/favicon.svg";
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(root) || !isAllowed(file)) {
    res.writeHead(file.startsWith(root) ? 404 : 403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(file.startsWith(root) ? "Not found" : "Forbidden");
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": types[path.extname(file)] || "application/octet-stream",
      "Content-Security-Policy": csp,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    });
    res.end(data);
  });
});

server.listen(port, host, () => {
  console.log(`Ballistics calculator on http://${host}:${port}`);
});
