import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import type { AgentScript, DialogHandler, DriverEvent, HelperHost, PiDriver } from "./index.js";
import { ScriptedDriver, SdkDriver } from "./index.js";

const secret = "PERSON-TYPED-SENTINEL";
const requests = [
  { kind: "confirm", title: "Continue?", message: "Proceed" },
  { kind: "select", title: "Choose", options: ["yes", "no"] },
  { kind: "input", title: "Key", placeholder: "masked by host" },
  { kind: "editor", title: "Edit", prefill: "draft" },
] as const;
const script: AgentScript = {
  version: 1,
  steps: [
    { action: "prompt", text: "/handled" },
    { action: "prompt", text: "/dialogs" },
    { action: "dialog", request: requests[0], answer: true },
    {
      action: "dialog",
      request: { ...requests[1], options: [...requests[1].options] },
      answer: "yes",
    },
    { action: "dialog", request: requests[2], answer: secret },
    { action: "dialog", request: requests[3], answer: "edited" },
    { action: "prompt", text: "hello" },
    { action: "event", event: { type: "turn_start" } },
    { action: "event", event: { type: "tool_start", id: "call-1", name: "hand_over", input: {} } },
    { action: "event", event: { type: "subagent_start", id: "task-1", work: "reading" } },
    { action: "event", event: { type: "subagent_end", id: "task-1", isError: false } },
    {
      action: "event",
      event: {
        type: "tool_end",
        id: "call-1",
        name: "hand_over",
        result: { content: [{ type: "text", text: "done" }], details: {} },
        isError: false,
      },
    },
    { action: "event", event: { type: "turn_end" } },
    { action: "event", event: { type: "turn_start" } },
    { action: "event", event: { type: "text", text: `hello ${secret.slice(0, 10)}` } },
    { action: "event", event: { type: "text", text: secret.slice(10) } },
    { action: "event", event: { type: "turn_end" } },
    { action: "steer", text: "follow" },
    { action: "abort" },
  ],
};

interface Fixture {
  driver: PiDriver;
  close(): Promise<void>;
}

async function sdkFixture(onDialog: DialogHandler): Promise<Fixture> {
  const dir = await mkdtemp(join(tmpdir(), "gs-driver-"));
  let calls = 0;
  const server = createServer(async (req, res) => {
    assert.equal(req.url, "/chat/completions");
    let body = "";
    for await (const chunk of req) body += chunk;
    assert.equal(JSON.parse(body).model, "fixture");
    calls++;
    if (body.includes('"fail-model"')) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "fixture provider failure" } }));
      return;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const chunk = (delta: unknown, finish: string | null = null) => {
      const frame = {
        id: "fixture",
        object: "chat.completion.chunk",
        choices: [{ index: 0, delta, finish_reason: finish }],
      };
      res.write(`data: ${JSON.stringify(frame)}\n\n`);
    };
    if (calls === 1) {
      chunk({
        tool_calls: [
          {
            index: 0,
            id: "call-1",
            type: "function",
            function: { name: "hand_over", arguments: "{}" },
          },
        ],
      });
    } else {
      chunk({ content: `hello ${secret.slice(0, 10)}` });
      chunk({ content: secret.slice(10) });
    }
    chunk({}, calls === 1 ? "tool_calls" : "stop");
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  // A local package manifest exercises package loading, not just inline factories.
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({ pi: { extensions: ["./fixture.mjs"] } }),
  );
  await writeFile(
    join(dir, "fixture.mjs"),
    `export default function(pi) {
      pi.registerCommand("handled", { description: "fixture", handler: async () => {} });
    }`,
  );
  const extensionFactory: ExtensionFactory = (pi) => {
    pi.registerProvider("offline-fixture", {
      baseUrl: `http://127.0.0.1:${address.port}`,
      api: "openai-completions",
      apiKey: "not-a-credential",
      models: [
        {
          id: "fixture",
          name: "Fixture",
          reasoning: false,
          input: ["text"],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 32768,
          maxTokens: 1024,
        },
      ],
    });
    pi.registerCommand("dialogs", {
      description: "Exercise host dialogs",
      handler: async (_args, ctx) => {
        assert.equal(await ctx.ui.confirm("Continue?", "Proceed"), true);
        assert.equal(await ctx.ui.select("Choose", ["yes", "no"]), "yes");
        assert.equal(await ctx.ui.input("Key", "masked by host"), secret);
        assert.equal(await ctx.ui.editor("Edit", "draft"), "edited");
      },
    });
    pi.registerCommand("wait", {
      description: "Wait for cancellation",
      handler: async (_args, ctx) => {
        await ctx.ui.input("Wait");
      },
    });
    pi.registerCommand("handoff", {
      description: "Visible handoff",
      handler: async () => {
        await pi.sendMessage({
          customType: "driver:handoff",
          content: "handoff",
          display: false,
          details: { id: "h1", target: "scout" },
        });
      },
    });
    pi.registerTool({
      name: "hand_over",
      label: "Fixture",
      description: "Offline fixture",
      parameters: { type: "object", properties: {} },
      execute: async () => {
        // How the harness tells the trace about the work it hands over.
        pi.events.emit("kinquiria:helpers", (host: HelperHost) => {
          host.announce({ type: "subagent_start", id: "task-1", work: "reading" });
          host.announce({ type: "subagent_end", id: "task-1", isError: false });
        });
        return { content: [{ type: "text", text: "done" }], details: {} };
      },
    });
  };
  try {
    const driver = await SdkDriver.create({
      cwd: dir,
      agentDir: join(dir, "agent"),
      model: { provider: "offline-fixture", id: "fixture" },
      harnessPackage: dir,
      extensionFactory,
      tools: ["hand_over"],
      onDialog,
    });
    return {
      driver,
      close: async () => {
        await driver.dispose();
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
        await rm(dir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

async function fixtureFor(
  kind: "scripted" | "sdk",
  agentScript: AgentScript,
  callback: DialogHandler,
): Promise<Fixture> {
  if (kind === "sdk") return sdkFixture(callback);
  const driver = await ScriptedDriver.create(agentScript, callback);
  return { driver, close: () => driver.dispose() };
}

for (const kind of ["scripted", "sdk"] as const) {
  test(`${kind}: lifecycle, streamed turns, tools, subagents, dialogs and secret isolation`, async (t) => {
    const logs: unknown[] = [];
    t.mock.method(console, "log", (...args: unknown[]) => logs.push(args));
    t.mock.method(console, "warn", (...args: unknown[]) => logs.push(args));
    t.mock.method(console, "error", (...args: unknown[]) => logs.push(args));
    const seen: unknown[] = [];
    const answers = [true, "yes", secret, "edited"];
    const onDialog: DialogHandler = async (request) => {
      seen.push(request);
      return answers.shift();
    };
    const fixture = await fixtureFor(kind, script, onDialog);
    const { driver } = fixture;
    const events: DriverEvent[] = [];
    const unsubscribe = driver.subscribe((event) => events.push(event));
    try {
      await driver.prompt("/handled");
      assert.equal(events.length, 0);
      await driver.prompt("/dialogs");
      assert.deepEqual(seen, requests);
      await driver.prompt("hello");
      assert.deepEqual(
        events.filter((event) => event.type !== "text").map((event) => event.type),
        [
          "dialog",
          "dialog",
          "dialog",
          "dialog",
          "turn_start",
          "tool_start",
          "subagent_start",
          "subagent_end",
          "tool_end",
          "turn_end",
          "turn_start",
          "turn_end",
        ],
      );
      assert.equal(
        events
          .filter((event) => event.type === "text")
          .map((event) => event.text)
          .join(""),
        "hello [REDACTED]",
      );
      assert.deepEqual(
        events.find((event) => event.type === "tool_start"),
        {
          type: "tool_start",
          id: "call-1",
          name: "hand_over",
          input: {},
        },
      );
      assert.deepEqual(
        events.find((event) => event.type === "tool_end"),
        {
          type: "tool_end",
          id: "call-1",
          name: "hand_over",
          result: { content: [{ type: "text", text: "done" }], details: {} },
          isError: false,
        },
      );
      assert.ok(!JSON.stringify(events).includes(secret));
      assert.ok(!JSON.stringify(logs).includes(secret));
      assert.equal(events.filter((event) => event.type === "error").length, 0);
      await driver.steer("follow");
      await driver.abort();
      unsubscribe();
      await driver.dispose();
      await driver.dispose();
      await assert.rejects(driver.prompt("after disposal"), /disposed/);
      await assert.rejects(driver.steer("after disposal"), /disposed/);
    } finally {
      await fixture.close();
    }
  });

  test(`${kind}: handoffs and provider errors share the event stream`, async () => {
    const fixture = await fixtureFor(
      kind,
      {
        version: 1,
        steps: [
          { action: "prompt", text: "/handoff" },
          { action: "event", event: { type: "handoff", id: "h1", target: "scout" } },
          { action: "prompt", text: "fail-model" },
          { action: "event", event: { type: "error", message: "fixture provider failure" } },
        ],
      },
      async () => undefined,
    );
    const events: DriverEvent[] = [];
    fixture.driver.subscribe((event) => events.push(event));
    try {
      await fixture.driver.prompt("/handoff");
      assert.deepEqual(events, [{ type: "handoff", id: "h1", target: "scout" }]);
      await fixture.driver.prompt("fail-model");
      assert.ok(
        events.some(
          (event) => event.type === "error" && event.message.includes("fixture provider failure"),
        ),
      );
    } finally {
      await fixture.close();
    }
  });

  for (const operation of ["abort", "dispose"] as const) {
    test(`${kind}: ${operation} cancels a pending dialog`, async () => {
      let entered!: () => void;
      const ready = new Promise<void>((resolve) => {
        entered = resolve;
      });
      let signal: AbortSignal | undefined;
      const callback: DialogHandler = async (_request, received) => {
        signal = received;
        entered();
        return new Promise(() => {});
      };
      const fixture = await fixtureFor(
        kind,
        {
          version: 1,
          steps: [
            { action: "prompt", text: "/wait" },
            { action: "dialog", request: { kind: "input", title: "Wait" } },
            ...(operation === "abort" ? [{ action: "abort" as const }] : []),
          ],
        },
        callback,
      );
      try {
        const prompt = fixture.driver.prompt("/wait");
        await ready;
        await fixture.driver[operation]();
        await prompt;
        assert.equal(signal?.aborted, true);
      } finally {
        await fixture.close();
      }
    });
  }

  test(`${kind}: dialog callback failures do not disclose thrown values`, async () => {
    const callback: DialogHandler = async () => {
      throw new Error(secret);
    };
    const fixture = await fixtureFor(
      kind,
      {
        version: 1,
        steps: [
          { action: "prompt", text: "/wait" },
          { action: "dialog", request: { kind: "input", title: "Wait" } },
        ],
      },
      callback,
    );
    const events: DriverEvent[] = [];
    fixture.driver.subscribe((event) => events.push(event));
    try {
      await fixture.driver.prompt("/wait");
      assert.deepEqual(events, [
        { type: "dialog", request: { kind: "input", title: "Wait" } },
        { type: "error", message: "Dialog callback failed" },
      ]);
    } finally {
      await fixture.close();
    }
  });
}

test("script rejects wrong prompts and answers without disclosing either value", async () => {
  const driver = await ScriptedDriver.create(script, async () => secret);
  await assert.rejects(
    driver.prompt(secret),
    /^Error: Script mismatch at step 0: expected prompt$/,
  );
  await driver.prompt("/handled");
  await assert.rejects(
    driver.prompt("/dialogs"),
    /^Error: Script mismatch at step 2: expected dialog answer$/,
  );
  await driver.dispose();
});

test("script version is checked", async () => {
  await assert.rejects(
    ScriptedDriver.create(
      { version: 2, steps: [] } as unknown as AgentScript,
      async () => undefined,
    ),
    /Unsupported agent script version/,
  );
});
