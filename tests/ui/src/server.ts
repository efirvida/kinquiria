import { readFile, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { fixtureDir, localize, root, verifyFixtures } from "./fixtures.ts";

export async function startServer() {
  const entries = await verifyFixtures();
  const design = await realpath(`${root}docs/design`);
  const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".md": "text/plain" };
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url!, "http://127.0.0.1").pathname);
      let bytes: Buffer;
      let type: string;
      const fixture = entries.find((entry) => pathname === `/__fixtures/${entry.file}`);
      if (fixture) {
        bytes = await readFile(new URL(fixture.file, fixtureDir));
        type = fixture.type;
        if (/javascript|css/.test(type)) bytes = Buffer.from(localize(bytes.toString(), entries, fixture.url, type));
        response.setHeader("Access-Control-Allow-Origin", "*");
      } else {
        const path = await realpath(resolve(design, `.${pathname}`));
        if (!path.startsWith(design + sep)) throw new Error("outside design directory");
        bytes = await readFile(path);
        type = types[extname(path)] ?? "application/octet-stream";
        if (/html|javascript|css/.test(type)) bytes = Buffer.from(localize(bytes.toString(), entries));
      }
      response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
      response.end(bytes);
    } catch {
      response.writeHead(404);
      response.end("Not found");
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing server address");
  return { origin: `http://127.0.0.1:${address.port}`, close: () => new Promise<void>((done, reject) => server.close((error) => error ? reject(error) : done())) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await startServer();
  console.log(server.origin);
  process.on("SIGTERM", async () => { await server.close(); });
}
