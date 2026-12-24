import { createHash, timingSafeEqual } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import type { WorkbenchServer } from "./dispatch.js";
import { createFileStreamer } from "./stream.js";

export interface HttpOptions {
  staticDir?: string;
  token: string;
  /** The project whose files `GET /files/<path>` streams (ADR-0060). Without it the route answers 404. */
  projectDir?: string;
}

/** The most a request holds: the picture of a chart is the largest (`charts.create`). */
const MAX_BODY = 8 * 1024 * 1024;
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".map": "application/json",
};

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * Browser-mode and test transport: HTTP POST for requests, Server-Sent Events for
 * events, loopback only. ADR-0013 decision 2 calls this a WebSocket; Node core has
 * no WebSocket server, and POST plus SSE carries the same messages with no dependency.
 */
export async function serveHttp(
  server: WorkbenchServer,
  options: HttpOptions,
): Promise<{ origin: string; close(): Promise<void> }> {
  const expected = digest(options.token);
  const authorized = (candidate: string | null | undefined) =>
    typeof candidate === "string" && timingSafeEqual(digest(candidate), expected);
  const streamer =
    options.projectDir === undefined
      ? undefined
      : createFileStreamer({ projectDir: options.projectDir });
  const staticRoot = options.staticDir ? await realpath(options.staticDir) : undefined;
  const streams = new Set<ServerResponse>();
  let port = 0;

  const text = (response: ServerResponse, status: number, body: string) => {
    response.writeHead(status, {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    });
    response.end(body);
  };

  const readBody = (request: IncomingMessage) =>
    new Promise<string | undefined>((done, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;
      request.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY) {
          done(undefined);
          request.destroy();
        } else chunks.push(chunk);
      });
      request.on("end", () => done(Buffer.concat(chunks).toString("utf8")));
      request.on("error", reject);
    });

  const httpServer = createServer(async (request, response) => {
    try {
      // A page on another origin that rebinds its DNS to 127.0.0.1 sends its own Host.
      const host = request.headers.host;
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`)
        return text(response, 403, "Forbidden");
      const url = new URL(request.url ?? "/", "http://127.0.0.1");

      if (url.pathname === "/rpc") {
        if (request.method !== "POST") return text(response, 405, "Method not allowed");
        const header = request.headers.authorization ?? "";
        if (!header.startsWith("Bearer ") || !authorized(header.slice("Bearer ".length))) {
          return text(response, 401, "Unauthorized");
        }
        const body = await readBody(request);
        if (body === undefined) return text(response, 413, "Payload too large");
        let message: unknown;
        try {
          message = JSON.parse(body);
        } catch {
          return text(response, 400, "Invalid JSON");
        }
        const result = await server.handle(message);
        response.writeHead(200, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        return void response.end(JSON.stringify(result));
      }

      if (url.pathname === "/events") {
        if (request.method !== "GET") return text(response, 405, "Method not allowed");
        // EventSource cannot set headers, so the token travels in the query for this route only.
        if (!authorized(url.searchParams.get("token"))) return text(response, 401, "Unauthorized");
        response.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-store",
          Connection: "keep-alive",
        });
        response.write(": connected\n\n");
        streams.add(response);
        // Work in progress can still announce something after the transport ended its streams.
        const stop = server.subscribe((event) => {
          if (!response.writableEnded) response.write(`data: ${JSON.stringify(event)}\n\n`);
        });
        response.on("close", () => {
          stop();
          streams.delete(response);
        });
        return;
      }

      // The raw request path: `new URL` would fold `%2e%2e` into the path before the streamer could refuse it.
      const rawPath = (request.url ?? "").split(/[?#]/, 1)[0] ?? "";
      if (rawPath.startsWith("/files/")) {
        if (streamer === undefined) return text(response, 404, "Not found");
        // An <img> or <video> cannot set headers, so the token may travel in the query, as for /events.
        const header = request.headers.authorization ?? "";
        const bearer = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : undefined;
        if (!authorized(url.searchParams.get("token")) && !authorized(bearer))
          return text(response, 401, "Unauthorized");
        let path: string;
        try {
          path = decodeURIComponent(rawPath.slice("/files/".length));
        } catch {
          return text(response, 400, "Bad path");
        }
        const answer = await streamer.serve({
          path,
          range: request.headers.range,
          method:
            request.method === "HEAD"
              ? "HEAD"
              : request.method === "GET"
                ? "GET"
                : ("OTHER" as "GET"),
        });
        response.writeHead(answer.status, answer.headers);
        if (answer.body === undefined || request.method === "HEAD") {
          answer.body?.destroy();
          return void response.end();
        }
        answer.body.on("error", () => response.destroy());
        response.on("close", () => answer.body?.destroy());
        return void answer.body.pipe(response);
      }

      if (request.method !== "GET" && request.method !== "HEAD")
        return text(response, 405, "Method not allowed");
      if (!staticRoot) return text(response, 404, "Not found");
      const pathname = decodeURIComponent(url.pathname);
      const path = await realpath(
        resolve(staticRoot, `.${pathname === "/" ? "/index.html" : pathname}`),
      );
      if (!path.startsWith(staticRoot + sep)) return text(response, 404, "Not found");
      const bytes = await readFile(path);
      response.writeHead(200, {
        "Content-Type": types[extname(path)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(request.method === "HEAD" ? undefined : bytes);
    } catch {
      if (!response.headersSent) text(response, 404, "Not found");
      else response.end();
    }
  });

  await new Promise<void>((done, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(0, "127.0.0.1", done);
  });
  const address = httpServer.address();
  if (!address || typeof address === "string") throw new Error("missing server address");
  port = address.port;

  return {
    origin: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((done, reject) => {
        for (const stream of streams) stream.end();
        httpServer.close((error) => (error ? reject(error) : done()));
        httpServer.closeAllConnections();
      }),
  };
}
