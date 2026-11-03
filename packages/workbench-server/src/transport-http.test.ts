import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { isEvent, isResponse } from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import { serveHttp } from "./transport-http.js";

const token = "t0ken-for-tests";

async function withHttp(run: (ctx: { origin: string; dir: string }) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "wb-http-"));
  const staticDir = join(dir, "static");
  await mkdir(staticDir);
  await writeFile(join(staticDir, "index.html"), "<!doctype html><title>t</title>");
  await writeFile(join(staticDir, "worker.mjs"), "export {};");
  await writeFile(join(dir, "secret.txt"), "outside");
  const server = createWorkbenchServer({ projectDir: dir, now: () => new Date(0) });
  const http = await serveHttp(server, { staticDir, token });
  try {
    await run({ origin: http.origin, dir });
  } finally {
    await http.close();
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
}

const rpc = (origin: string, body: unknown, auth?: string) =>
  fetch(`${origin}/rpc`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) },
    body: JSON.stringify(body),
  });

test("listens on 127.0.0.1 only", () =>
  withHttp(async ({ origin }) => {
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    const port = Number(new URL(origin).port);
    await assert.rejects(
      new Promise((resolve, reject) => {
        const probe = request({ host: "::1", port, path: "/" }, resolve);
        probe.on("error", reject);
        probe.end();
      }),
    );
  }));

test("rpc and events refuse a missing or wrong token with 401", () =>
  withHttp(async ({ origin }) => {
    const body = { id: "1", method: "app.ping", params: {} };
    assert.equal((await rpc(origin, body)).status, 401);
    assert.equal((await rpc(origin, body, "Bearer wrong")).status, 401);
    assert.equal((await rpc(origin, body, `Basic ${token}`)).status, 401);
    assert.equal((await fetch(`${origin}/events`)).status, 401);
    assert.equal((await fetch(`${origin}/events?token=wrong`)).status, 401);
  }));

test("an rpc round trip returns the server's response", () =>
  withHttp(async ({ origin, dir }) => {
    const response = await rpc(
      origin,
      { id: "7", method: "app.info", params: {} },
      `Bearer ${token}`,
    );
    assert.equal(response.status, 200);
    const json: unknown = await response.json();
    assert.ok(isResponse(json));
    assert.deepEqual(json, {
      id: "7",
      ok: true,
      result: { protocol: 1, projectName: basename(dir), serverPid: process.pid },
    });
    const bad = await rpc(origin, { id: "8", method: "nope", params: {} }, `Bearer ${token}`);
    assert.equal(((await bad.json()) as { error: { code: string } }).error.code, "unknown_method");
    const garbage = await fetch(`${origin}/rpc`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: "{not json",
    });
    assert.equal(garbage.status, 400);
  }));

test("an event reaches an SSE subscriber", () =>
  withHttp(async ({ origin }) => {
    const stream = await fetch(`${origin}/events?token=${token}`);
    assert.equal(stream.status, 200);
    assert.match(stream.headers.get("content-type") ?? "", /^text\/event-stream/);
    const reader = stream.body?.getReader();
    assert.ok(reader);
    const decoder = new TextDecoder();
    let text = "";
    const pending = (async () => {
      while (!text.includes("app.pinged")) {
        const chunk = await reader.read();
        if (chunk.done) break;
        text += decoder.decode(chunk.value);
      }
    })();
    await rpc(origin, { id: "9", method: "app.ping", params: {} }, `Bearer ${token}`);
    await pending;
    await reader.cancel();
    const line = text.split("\n").find((l) => l.startsWith("data: "));
    assert.ok(line, text);
    const event: unknown = JSON.parse(line.slice("data: ".length));
    assert.ok(isEvent(event));
    assert.deepEqual(event, { event: "app.pinged", data: { at: "1970-01-01T00:00:00.000Z" } });
  }));

test("static files are served and path traversal is rejected", () =>
  withHttp(async ({ origin }) => {
    const index = await fetch(`${origin}/index.html`);
    assert.equal(index.status, 200);
    assert.match(index.headers.get("content-type") ?? "", /^text\/html/);
    assert.equal((await fetch(`${origin}/`)).status, 200);
    // pdf.js's module worker is refused unless `.mjs` is served as JavaScript.
    assert.match(
      (await fetch(`${origin}/worker.mjs`)).headers.get("content-type") ?? "",
      /^text\/javascript/,
    );
    assert.equal((await fetch(`${origin}/missing.js`)).status, 404);
    // fetch normalizes "..", so send the raw request line.
    const raw = (path: string) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = request(
          { host: "127.0.0.1", port: Number(new URL(origin).port), path },
          (res) => {
            let body = "";
            res.on("data", (c) => (body += c));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
          },
        );
        req.on("error", reject);
        req.end();
      });
    for (const path of [
      "/../secret.txt",
      "/%2e%2e/secret.txt",
      "/..%2fsecret.txt",
      "/%2e%2e%2fsecret.txt",
    ]) {
      const result = await raw(path);
      assert.notEqual(result.status, 200, path);
      assert.doesNotMatch(result.body, /outside/, path);
    }
  }));

test("a foreign Host header is refused", () =>
  withHttp(async ({ origin }) => {
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port: Number(new URL(origin).port),
          path: "/index.html",
          headers: { host: "evil.example" },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("error", reject);
      req.end();
    });
    assert.equal(status, 403);
  }));
