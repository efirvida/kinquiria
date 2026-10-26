import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { MessageChannel, type MessagePort } from "node:worker_threads";
import { isEvent, isResponse, type WorkbenchEvent, type WorkbenchResponse } from "./protocol.js";
import { createWorkbenchServer } from "./server.js";
import { servePort } from "./transport-port.js";

function adapt(port: MessagePort) {
  return {
    postMessage: (message: unknown) => port.postMessage(message),
    onMessage: (callback: (message: unknown) => void) => port.on("message", callback),
  };
}

test("servePort answers requests and forwards events over a real MessageChannel", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-port-"));
  const { port1, port2 } = new MessageChannel();
  const server = createWorkbenchServer({ projectDir: dir, now: () => new Date(0) });
  const stop = servePort(server, adapt(port1));
  const received: unknown[] = [];
  const waiting: Array<() => void> = [];
  port2.on("message", (message) => {
    received.push(message);
    waiting.shift()?.();
  });
  const next = () => new Promise<void>((resolve) => waiting.push(resolve));
  try {
    const first = next();
    port2.postMessage({ id: "1", method: "app.info", params: {} });
    await first;
    const info = received[0];
    assert.ok(isResponse(info));
    assert.deepEqual((info as WorkbenchResponse).ok && (info as { result: unknown }).result, {
      protocol: 1,
      projectName: basename(dir),
      serverPid: process.pid,
    });

    const second = next();
    const third = next();
    port2.postMessage({ id: "2", method: "app.ping", params: {} });
    await Promise.all([second, third]);
    const rest = received.slice(1);
    assert.equal(rest.filter(isResponse).length, 1);
    const events = rest.filter(isEvent) as WorkbenchEvent[];
    assert.deepEqual(events, [{ event: "app.pinged", data: { at: "1970-01-01T00:00:00.000Z" } }]);

    const bad = next();
    port2.postMessage("garbage");
    await bad;
    const answer = received[3];
    assert.ok(isResponse(answer));
    assert.equal((answer as WorkbenchResponse).ok, false);
  } finally {
    stop();
    port1.close();
    port2.close();
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
