import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { AcpDriver } from "./acp.js";
import type { DialogRequest, DriverEvent } from "./types.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = join(here, "..", "src", "acp-agent.fixture.mjs");

interface Setup {
  readonly driver: AcpDriver;
  readonly events: DriverEvent[];
  readonly dialogs: DialogRequest[];
  readonly messages: string[];
}

/** One driver per test, against the fake agent in the given scenario. */
function setup(
  scenario: string,
  options: { answer?: boolean | undefined; requestTimeoutMs?: number } = {},
): Setup {
  const events: DriverEvent[] = [];
  const dialogs: DialogRequest[] = [];
  const messages: string[] = [];
  const driver = new AcpDriver({
    command: process.execPath,
    args: [fixture],
    cwd: here,
    env: { ACP_SCENARIO: scenario },
    requestTimeoutMs: options.requestTimeoutMs ?? 5000,
    onDialog: async (request) => {
      dialogs.push(request);
      if (request.kind === "confirm") messages.push(request.message);
      return options.answer;
    },
  });
  driver.subscribe((event) => events.push(event));
  return { driver, events, dialogs, messages };
}

const texts = (events: readonly DriverEvent[]): string =>
  events
    .filter((event) => event.type === "text")
    .map((event) => (event.type === "text" ? event.text : ""))
    .join("");

const errors = (events: readonly DriverEvent[]): string[] =>
  events
    .filter((event) => event.type === "error")
    .map((event) => (event.type === "error" ? event.message : ""));

/** Wait until the condition holds; the driver is asynchronous by nature. */
async function until(condition: () => boolean, label: string): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`timed out waiting for ${label}`);
}

describe("acp driver", () => {
  it("streams the agent's message and closes the turn", async () => {
    const { driver, events } = setup("happy");
    try {
      await driver.prompt("hello");
      assert.equal(texts(events), "Hello there");
      assert.deepEqual(errors(events), []);
      assert.deepEqual(
        events.map((event) => event.type),
        ["turn_start", "text", "text", "turn_end"],
      );
    } finally {
      await driver.dispose();
    }
  });

  it("asks the person before a tool call and sends the allowed option", async () => {
    const { driver, events, dialogs, messages } = setup("permission", { answer: true });
    try {
      await driver.prompt("write it");
      assert.equal(dialogs.length, 1);
      const [dialog] = dialogs;
      const [message] = messages;
      assert.ok(dialog !== undefined && message !== undefined, "the person was asked once");
      assert.equal(dialog.kind, "confirm");
      assert.match(dialog.title, /Allow: Write analysis\/out\.csv/);
      assert.match(message, /Kind: edit/);
      assert.match(message, /Path: \/tmp\/project\/analysis\/out\.csv/, "paths shown in full");
      assert.match(message, /Options: Allow once, Reject/);
      assert.equal(texts(events), "decision:allow");
    } finally {
      await driver.dispose();
    }
  });

  it("sends the rejected option when the person declines", async () => {
    const { driver, events } = setup("permission", { answer: false });
    try {
      await driver.prompt("write it");
      assert.equal(texts(events), "decision:reject");
    } finally {
      await driver.dispose();
    }
  });

  it("answers cancelled when the person does not decide", async () => {
    const { driver, events } = setup("permission", { answer: undefined });
    try {
      await driver.prompt("write it");
      assert.equal(texts(events), "decision:cancelled");
    } finally {
      await driver.dispose();
    }
  });

  it("maps tool calls to start and end events, with failure as an error result", async () => {
    const { driver, events } = setup("tool");
    try {
      await driver.prompt("run the tests");
      const start = events.find((event) => event.type === "tool_start");
      const end = events.find((event) => event.type === "tool_end");
      assert.ok(start && start.type === "tool_start");
      assert.equal(start.id, "call-7");
      assert.equal(start.name, "Run pytest");
      assert.deepEqual(start.input, { command: "pytest -q" });
      assert.ok(end && end.type === "tool_end");
      assert.equal(end.id, "call-7");
      assert.equal(end.isError, true);
      assert.equal(end.result, "1 failed");
    } finally {
      await driver.dispose();
    }
  });

  it("cancels the turn without reporting an error", async () => {
    const { driver, events } = setup("cancel");
    try {
      const turn = driver.prompt("long job");
      await until(() => texts(events) === "working", "the turn to start");
      await driver.abort();
      await turn;
      assert.deepEqual(errors(events), []);
      assert.equal(events.at(-1)?.type, "turn_end");
    } finally {
      await driver.dispose();
    }
  });

  it("fails loudly when the agent speaks another protocol version", async () => {
    const { driver, events } = setup("badversion");
    try {
      await driver.prompt("hello");
      const [message] = errors(events);
      assert.match(String(message), /ACP 2/);
      assert.match(String(message), /speaks 1/);
    } finally {
      await driver.dispose();
    }
  });

  it("names an unknown session instead of hanging", async () => {
    const { driver, events } = setup("unknown-session");
    try {
      await driver.prompt("hello");
      assert.match(String(errors(events)[0]), /unknown session/);
      assert.match(String(errors(events)[0]), /-32002/);
    } finally {
      await driver.dispose();
    }
  });

  it("gives up on a turn that never answers, within its own timeout", async () => {
    // The handshake needs real process startup, so the limit is generous; the hang is the prompt.
    const { driver, events } = setup("hang", { requestTimeoutMs: 1000 });
    try {
      await driver.prompt("hello");
      assert.match(String(errors(events)[0]), /no answer to session\/prompt within 1000 ms/);
    } finally {
      await driver.dispose();
    }
  });

  it("refuses to steer and says why", async () => {
    const { driver } = setup("happy");
    try {
      await assert.rejects(driver.steer("go left"), /ACP has no steering/);
    } finally {
      await driver.dispose();
    }
  });

  it("disposes idempotently and refuses work afterwards", async () => {
    const { driver } = setup("happy");
    await driver.dispose();
    await driver.dispose();
    await assert.rejects(driver.prompt("hello"), /Driver is disposed/);
    assert.throws(() => driver.subscribe(() => undefined), /Driver is disposed/);
  });
});
