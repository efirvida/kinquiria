import assert from "node:assert/strict";
import { test } from "node:test";
import { MessageChannel } from "node:worker_threads";
import {
  isEvent,
  isResponse,
  validateEvent,
  validateResult,
  type WorkbenchEvent,
} from "./protocol.js";
import { withHarness } from "./test-support.js";
import { serveHttp } from "./transport-http.js";
import { servePort } from "./transport-port.js";

const token = "library-token";

test("library.sources makes one round trip over the HTTP transport against the fixture", () =>
  withHarness(async ({ server }) => {
    const http = await serveHttp(server, { token });
    try {
      const response = await fetch(`${http.origin}/rpc`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({
          id: "1",
          method: "library.sources",
          params: { libraryId: "thesis", limit: 3 },
        }),
      });
      assert.equal(response.status, 200);
      const json: unknown = await response.json();
      assert.ok(isResponse(json) && json.ok);
      const result = (json as { result: { total: number; rows: { qualifiedRef: string }[] } })
        .result;
      assert.deepEqual(validateResult("library.sources", result), []);
      assert.equal(result.total, 12);
      assert.deepEqual(
        result.rows.map((r) => r.qualifiedRef),
        ["thesis:S-0001", "thesis:S-0002", "thesis:S-0003"],
      );
    } finally {
      await http.close();
    }
  }));

test("task and library events reach an SSE subscriber", () =>
  withHarness(async ({ server, call, finished }) => {
    const http = await serveHttp(server, { token });
    const controller = new AbortController();
    try {
      const stream = await fetch(`${http.origin}/events?token=${token}`, {
        signal: controller.signal,
      });
      const reader = stream.body?.getReader();
      assert.ok(reader);
      const received: WorkbenchEvent[] = [];
      let buffer = "";
      const pump = (async () => {
        const decoder = new TextDecoder();
        for (;;) {
          const chunk = await reader.read().catch(() => ({ done: true, value: undefined }));
          if (chunk.done) return;
          buffer += decoder.decode(chunk.value);
          for (let cut = buffer.indexOf("\n\n"); cut >= 0; cut = buffer.indexOf("\n\n")) {
            const line = buffer
              .slice(0, cut)
              .split("\n")
              .find((l) => l.startsWith("data: "));
            buffer = buffer.slice(cut + 2);
            if (line) received.push(JSON.parse(line.slice(6)) as WorkbenchEvent);
          }
        }
      })();
      const { taskId } = await call("import.folder.start", {
        folder: "papers",
        libraryId: "thesis",
        lookupOnline: false,
      });
      await finished(taskId);
      for (let i = 0; i < 100 && !received.some((e) => e.event === "library.changed"); i++)
        await new Promise((r) => setTimeout(r, 20));
      controller.abort();
      await pump;
      assert.ok(received.some((e) => e.event === "task.updated"));
      assert.ok(received.some((e) => e.event === "library.changed"));
      for (const event of received) assert.deepEqual(validateEvent(event), []);
    } finally {
      controller.abort();
      await http.close();
    }
  }));

test("task events reach a MessagePort subscriber", () =>
  withHarness(async ({ server, call, finished }) => {
    const { port1, port2 } = new MessageChannel();
    const stop = servePort(server, {
      postMessage: (m) => port1.postMessage(m),
      onMessage: (cb) => port1.on("message", cb),
    });
    const received: unknown[] = [];
    port2.on("message", (m) => received.push(m));
    try {
      const { taskId } = await call("import.folder.start", {
        folder: "papers",
        libraryId: "thesis",
        lookupOnline: false,
      });
      await finished(taskId);
      await new Promise((r) => setTimeout(r, 50));
      const events = received.filter(isEvent);
      assert.ok(events.some((e) => e.event === "task.updated"));
      for (const event of events) assert.deepEqual(validateEvent(event), []);
    } finally {
      stop();
      port1.close();
      port2.close();
    }
  }));
