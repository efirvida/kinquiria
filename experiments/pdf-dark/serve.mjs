import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const here = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(here, "../..");
export const pdfjsDir = join(root, "node_modules/.pnpm/pdfjs-dist@6.4.299/node_modules/pdfjs-dist");
const types = { ".mjs": "text/javascript", ".html": "text/html", ".pdf": "application/pdf", ".bcmap": "application/octet-stream", ".js": "text/javascript", ".pfb": "application/octet-stream", ".ttf": "application/octet-stream" };
const mounts = [["/pdfjs/", pdfjsDir], ["/fixtures/", join(here, "fixtures")], ["/repo/", root], ["/", here]];
export function serve() {
  return new Promise((ok) => {
    const s = createServer(async (req, res) => {
      const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
      for (const [prefix, dir] of mounts) {
        if (!u.startsWith(prefix)) continue;
        const f = normalize(join(dir, u.slice(prefix.length) || "index.html"));
        if (!f.startsWith(dir)) break;
        try { const b = await readFile(f); res.writeHead(200, { "content-type": types[extname(f)] ?? "application/octet-stream" }); res.end(b); return; } catch { /* next mount */ }
      }
      res.writeHead(404); res.end();
    }).listen(0, "127.0.0.1", () => ok({ port: s.address().port, close: () => s.close() }));
  });
}
