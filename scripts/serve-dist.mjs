// Serves dist/ on this computer the way Vercel does: the rewrites and headers in vercel.json, and
// 404.html for an unknown address. Used by the browser tests. The API answers "off".
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, normalize } from "node:path";

const config = JSON.parse(await readFile("vercel.json", "utf8"));
const headers = config.headers.find((h) => h.source === "/(.*)").headers;
const rewrites = config.rewrites.map((r) => new RegExp(`^${r.source.replace(":id", "[^/]+")}$`));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json", ".xml": "application/xml", ".txt": "text/plain" };
const read = (path) => readFile(`dist${path}`).catch(() => null);
const port = Number(process.env.PORT || 5198);

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://localhost").pathname));
  for (const h of headers) res.setHeader(h.key, h.value);
  if (path.startsWith("/api/")) {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ on: false, status: "links", links: [] }));
  }
  const file = path === "/" ? "/index.html" : path;
  let body = extname(file) ? await read(file) : (await read(`${file}/index.html`)) ?? (rewrites.some((r) => r.test(path)) ? await read("/index.html") : null);
  let type = TYPES[extname(file) || ".html"] || "application/octet-stream";
  let status = 200;
  if (!body) {
    status = 404;
    type = TYPES[".html"];
    body = await read("/404.html");
  }
  res.writeHead(status, { "Content-Type": type });
  return res.end(body);
}).listen(port, () => console.log(`http://localhost:${port}`));
