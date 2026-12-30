import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { isResponse, type WorkbenchEvent } from "./protocol.js";
import { createWorkbenchServer } from "./server.js";

async function withServer(
  run: (ctx: { dir: string; server: ReturnType<typeof createWorkbenchServer> }) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "wb-server-"));
  const server = createWorkbenchServer({
    projectDir: dir,
    now: () => new Date("2026-01-02T03:04:05Z"),
  });
  try {
    await run({ dir, server });
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
}

test("app.info reports the protocol, the project directory's basename and this process", () =>
  withServer(async ({ dir, server }) => {
    const response = await server.handle({ id: "a", method: "app.info", params: {} });
    assert.deepEqual(response, {
      id: "a",
      ok: true,
      result: { protocol: 1, projectName: basename(dir), serverPid: process.pid },
    });
  }));

test("app.ping answers pong and emits one event stamped by the injected clock", () =>
  withServer(async ({ server }) => {
    const events: WorkbenchEvent[] = [];
    const stop = server.subscribe((event) => events.push(event));
    assert.deepEqual(await server.handle({ id: "p", method: "app.ping", params: {} }), {
      id: "p",
      ok: true,
      result: { pong: true },
    });
    stop();
    await server.handle({ id: "q", method: "app.ping", params: {} });
    assert.deepEqual(events, [{ event: "app.pinged", data: { at: "2026-01-02T03:04:05.000Z" } }]);
  }));

test("an unknown method is unknown_method, including inherited object keys", () =>
  withServer(async ({ server }) => {
    for (const method of ["nope", "constructor", "__proto__", "toString"]) {
      const response = await server.handle({ id: "u", method, params: {} });
      assert.equal(response.ok, false);
      assert.equal((response as { error: { code: string } }).error.code, "unknown_method");
    }
  }));

test("invalid params are invalid_params, whatever their shape", () =>
  withServer(async ({ server }) => {
    for (const params of [{ extra: 1 }, "x", [], 5, null]) {
      const response = await server.handle({ id: "i", method: "app.info", params });
      assert.equal(response.ok, false, JSON.stringify(params));
      assert.equal((response as { error: { code: string } }).error.code, "invalid_params");
      assert.equal(response.id, "i");
    }
  }));

test("a malformed request is invalid_request and still yields a valid response", () =>
  withServer(async ({ server }) => {
    const response = await server.handle({ nonsense: true });
    assert.equal(isResponse(response), true);
    assert.equal(response.ok, false);
    assert.equal((response as { error: { code: string } }).error.code, "invalid_request");
  }));

test("a throwing handler is internal and never echoes the message or a stack", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-server-"));
  // The clock is asked by the method, and once before, when the server is made.
  let made = false;
  const server = createWorkbenchServer({
    projectDir: dir,
    now: () => {
      if (made) throw new Error("secret /home/someone/path");
      return new Date(0);
    },
  });
  made = true;
  try {
    const response = await server.handle({ id: "t", method: "app.ping", params: {} });
    assert.equal(response.ok, false);
    const error = (response as { error: { code: string; message: string } }).error;
    assert.equal(error.code, "internal");
    assert.doesNotMatch(JSON.stringify(response), /secret|home|\bat\b.*\(|stack/);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("close drops listeners and later requests fail with closed", () =>
  withServer(async ({ server }) => {
    const events: WorkbenchEvent[] = [];
    server.subscribe((event) => events.push(event));
    await server.close();
    const response = await server.handle({ id: "c", method: "app.ping", params: {} });
    assert.equal(response.ok, false);
    assert.equal((response as { error: { code: string } }).error.code, "closed");
    assert.deepEqual(events, []);
  }));
