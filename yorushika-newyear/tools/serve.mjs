/**
 * Tiny zero-dependency static server for local preview.
 *
 * Usage:
 *   node tools/serve.mjs            # this computer only
 *   node tools/serve.mjs 4173 --lan # this computer + same Wi-Fi phones
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import os from "node:os";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const cliArgs = process.argv.slice(2);
const flags = new Set(cliArgs.filter((arg) => arg.startsWith("--")));
const positional = cliArgs.filter((arg) => !arg.startsWith("--"));
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const port = Number(positional[0] || process.env.PORT || 4173);
const lan = flags.has("--lan") || process.env.HOST === "0.0.0.0";
const host = process.env.HOST || (lan ? "0.0.0.0" : "127.0.0.1");

function lanAddresses() {
  const addresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === "IPv4" && !entry.internal) addresses.push(entry.address);
    }
  }
  return [...new Set(addresses)];
}

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", `http://${request.headers.host || host}`);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/") pathname = "/index.html";

    const target = normalize(join(root, pathname));
    if (target !== root && !target.startsWith(root + sep)) {
      response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Forbidden");
      return;
    }

    const info = await stat(target);
    const file = info.isDirectory() ? join(target, "index.html") : target;
    const body = await readFile(file);
    response.writeHead(200, {
      "Content-Type": types[extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache",
      "Content-Length": body.length,
    });
    response.end(body);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
  }
});

server.listen(port, host, () => {
  console.log(`夜鹿 · 本命歌词签 → http://localhost:${port}/`);
  if (host === "0.0.0.0" || host === "::") {
    const addresses = lanAddresses();
    for (const address of addresses) {
      console.log(`同一 Wi-Fi 的手机 → http://${address}:${port}/`);
    }
    if (addresses.length === 0) {
      console.log("没有找到局域网 IPv4 地址。");
    }
    console.log("手机打不开时，请确认手机和电脑在同一个 Wi-Fi，并在 Windows 防火墙里允许 Node.js 的专用网络访问。");
  }
});
