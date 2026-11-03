import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { createProjectProcess } from "../src/main/project-process.ts";

function rig(timeoutMs = 1000) {
  const server = Object.assign(new EventEmitter(), {
    sent: [] as unknown[],
    killed: false,
    postMessage(message: unknown) {
      this.sent.push(message);
    },
    kill() {
      this.killed = true;
      return true;
    },
  });
  const port = Object.assign(new EventEmitter(), {
    sent: [] as unknown[],
    closed: false,
    postMessage(message: unknown) {
      this.sent.push(message);
    },
    start() {},
    close() {
      this.closed = true;
    },
  });
  const control = new AbortController();
  const backend = createProjectProcess({ server, port, signal: control.signal, timeoutMs });
  return { server, port, control, backend };
}

test("shutdown waits for flush acknowledgement before killing; pending work is refused and late replies ignored", async () => {
  const { server, port, backend } = rig();
  const pending = backend.request("files.tree", {});
  const rejected = assert.rejects(pending, {
    code: "server_closed",
    message: "Project server closed",
  });
  let settled = false;
  const close = backend.close().then(() => {
    settled = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);
  assert.equal(server.killed, false);
  assert.deepEqual(server.sent, [{ kind: "workbench:shutdown" }]);
  server.emit("message", { kind: "workbench:closed", ok: true });
  await close;
  await rejected;
  assert.equal(server.killed, true);
  assert.equal(port.closed, true);
  port.emit("message", {
    data: { id: (port.sent[0] as { id: string }).id, ok: true, result: "stale" },
  });
  await backend.close();
});

test("shutdown timeout and negative acknowledgement are explicit failures with forced cleanup", async () => {
  const slow = rig(10);
  await assert.rejects(slow.backend.close(), {
    message: "Project server shutdown timed out; conversation flush is not confirmed",
  });
  assert.equal(slow.server.killed, true);
  const failed = rig();
  const close = failed.backend.close();
  failed.server.emit("message", { kind: "workbench:closed", ok: false });
  await assert.rejects(close, {
    message: "Project server shutdown failed; conversation flush is not confirmed",
  });
  assert.equal(failed.server.killed, true);
});

test("ordinary replies/events work, readiness times out, and unexpected exits refuse pending requests", async () => {
  const { backend, server, port } = rig(10);
  const events: unknown[] = [];
  backend.subscribe((event) => events.push(event));
  const result = backend.request("app.ping", {});
  const id = (port.sent[0] as { id: string }).id;
  port.emit("message", { data: { id, ok: true, result: { pong: true } } });
  assert.deepEqual(await result, { pong: true });
  port.emit("message", { data: { event: "app.pinged", data: { at: "now" } } });
  assert.equal(events.length, 1);
  await assert.rejects(backend.request("app.info", {}), {
    code: "server_timeout",
    message: "Project server did not become ready within the deadline",
  });
  const pending = backend.request("files.tree", {});
  const rejected = assert.rejects(pending, {
    code: "server_closed",
    message: "Project server closed",
  });
  server.emit("exit", 1);
  await rejected;
  await assert.rejects(backend.close(), /conversation flush is not confirmed/);
});
