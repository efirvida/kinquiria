import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { normalizePiEventCompat } from "./compat.js";
import type { AgentScript, DriverEvent } from "./index.js";
import { ScriptedDriver } from "./index.js";

test("versioned JSON scripts preserve ordinary streamed text", async () => {
  const json = await readFile(new URL("../examples/hello.v1.json", import.meta.url), "utf8");
  const driver = await ScriptedDriver.create(
    JSON.parse(json) as AgentScript,
    async () => undefined,
  );
  const events: DriverEvent[] = [];
  driver.subscribe((event) => events.push(event));
  try {
    await driver.prompt("Hello");
    assert.deepEqual(events, [
      { type: "turn_start" },
      { type: "text", text: "Hello, scientist." },
      { type: "turn_end" },
    ]);
  } finally {
    await driver.dispose();
  }
});

const waitingScript = {
  version: 1 as const,
  steps: [
    { action: "prompt" as const, text: "wait" },
    { action: "dialog" as const, request: { kind: "input" as const, title: "Wait" } },
    { action: "abort" as const },
  ],
};

test("script abort cancels an outstanding dialog and suppresses late events", async () => {
  let entered!: () => void;
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let signal: AbortSignal | undefined;
  const driver = await ScriptedDriver.create(waitingScript, async (_request, received) => {
    signal = received;
    entered();
    return new Promise(() => {});
  });
  const prompt = driver.prompt("wait");
  await ready;
  await driver.abort();
  await prompt;
  assert.equal(signal?.aborted, true);
  await driver.dispose();
});

test("script rejects a missing abort and preserves its input cursor", async () => {
  const driver = await ScriptedDriver.create(
    { version: 1, steps: [{ action: "prompt", text: "expected" }] },
    async () => undefined,
  );
  await assert.rejects(driver.abort(), /Script mismatch at step 0: expected abort/);
  await driver.prompt("expected");
  await driver.dispose();
});

test("dialog answers are redacted from nested results, keys and errors", async () => {
  const secret = "typed-key-sentinel";
  const driver = await ScriptedDriver.create(
    {
      version: 1,
      steps: [
        { action: "prompt", text: "key" },
        { action: "dialog", request: { kind: "input", title: "Key" }, answer: secret },
        {
          action: "event",
          event: {
            type: "tool_end",
            id: "t1",
            name: "fixture",
            result: { [secret]: { nested: [secret] } },
            isError: false,
          },
        },
        { action: "event", event: { type: "error", message: `failed ${secret}` } },
      ],
    },
    async () => secret,
  );
  const events: DriverEvent[] = [];
  driver.subscribe((event) => events.push(event));
  try {
    await driver.prompt("key");
    assert.deepEqual(events.slice(1), [
      {
        type: "tool_end",
        id: "t1",
        name: "fixture",
        result: { "[REDACTED]": { nested: ["[REDACTED]"] } },
        isError: false,
      },
      { type: "error", message: "failed [REDACTED]" },
    ]);
  } finally {
    await driver.dispose();
  }
});

test("a stream listener can synchronously abort a dialog", { timeout: 1000 }, async () => {
  let callbackCalls = 0;
  const driver = await ScriptedDriver.create(waitingScript, async () => {
    callbackCalls++;
    return new Promise(() => {});
  });
  driver.subscribe((event) => {
    if (event.type === "dialog") void driver.abort();
  });
  try {
    await driver.prompt("wait");
    assert.equal(callbackCalls, 0);
  } finally {
    await driver.dispose();
  }
});

test("each answer says what it used; without a price in the catalogue there is no cost, not a zero", () => {
  const answer = (total: number, more: object = {}) =>
    normalizePiEventCompat({
      type: "message_end",
      message: {
        role: "assistant",
        content: [],
        usage: { totalTokens: 120, cacheRead: 20, cost: { total } },
        ...more,
      },
    } as never);
  assert.deepEqual(answer(0.25), [{ type: "usage", tokens: 120, cached: 20, cost: 0.25 }]);
  assert.deepEqual(answer(0), [{ type: "usage", tokens: 120, cached: 20 }]);
  assert.deepEqual(answer(0, { stopReason: "error", errorMessage: "stopped" }), [
    { type: "usage", tokens: 120, cached: 20 },
    { type: "error", message: "stopped" },
  ]);
  // What is spent to keep the provider's cache while nobody writes is counted as well.
  const usage = { totalTokens: 9001, cacheRead: 9000, cost: { total: 0.01 } };
  const kept = { type: "entry_appended", entry: { type: "usage", kind: "cache_warm", usage } };
  assert.deepEqual(normalizePiEventCompat(kept as never), [
    { type: "usage", tokens: 9001, cached: 9000, cost: 0.01 },
  ]);
});
