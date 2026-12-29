import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { describe, it } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import type { HelperSession, OpenHelperRequest, WorkEvent } from "./helpers.js";
import { PANEL_MAX } from "./routes.js";
import type { LaunchRequest } from "./runtime.js";
import { SessionRuntime } from "./sessions.js";

const request = (extra: Partial<LaunchRequest> = {}): LaunchRequest => ({
  posture: "reader",
  brief: "read",
  model: "p/m",
  thinking: "low",
  ceiling: "medium",
  context: "fresh",
  background: true,
  cwd: tmpdir(),
  ...extra,
});

interface Opened {
  readonly request: OpenHelperRequest;
  readonly said: string[];
  disposed: number;
}
/** A host whose sessions do what `act` says; an abort ends their prompt with no answer. */
function rig(
  act: (one: Opened, text: string) => Promise<string>,
  options: { timeoutMs?: number; patienceMs?: number } = {},
) {
  const opened: Opened[] = [];
  const told: WorkEvent[] = [];
  const runtime = new SessionRuntime(
    {
      open: async (asked) => {
        const one: Opened = { request: asked, said: [], disposed: 0 };
        opened.push(one);
        let level: string = asked.thinking;
        let halt = () => {};
        const session: HelperSession = {
          prompt: async (text) => {
            one.said.push(text);
            const cut = new Promise<object>((resolve) => {
              // An answer that was already whole when the abort came is still there, as in the real session.
              halt = () => void setTimeout(() => resolve({}));
            });
            return Promise.race([act(one, text).then((answer) => ({ text: answer })), cut]);
          },
          thinking: () => level,
          setThinking: (next) => {
            level = next;
          },
          abort: async () => halt(),
          dispose: async () => {
            one.disposed++;
          },
        };
        return session;
      },
    },
    { ...options, announce: (event) => told.push(event) },
  );
  return { runtime, opened, told };
}
const use = (one: Opened, name: string, params: object) => {
  const tool = one.request.own.find((own) => own.name === name);
  assert.ok(tool, name);
  return tool.execute("t", params as never);
};

describe("a task in a session of its own", () => {
  it("no more than its places work at once; one that waits and is stopped never opens", async () => {
    let working = 0;
    let most = 0;
    const { runtime, opened } = rig(async () => {
      most = Math.max(most, ++working);
      await pause(20);
      working--;
      return "{}";
    });
    const runs = await Promise.all(
      Array.from({ length: PANEL_MAX + 3 }, (_, at) => runtime.launch(request({ brief: `${at}` }))),
    );
    const last = runs.at(-1)?.runId as string;
    runtime.stop(last);
    const results = await Promise.all(runs.map(({ runId }) => runtime.ended(runId)));
    assert.equal(most, PANEL_MAX);
    assert.equal(opened.length, PANEL_MAX + 2);
    assert.deepEqual(
      results.map((one) => one.status),
      [...Array.from({ length: PANEL_MAX + 2 }, () => "completed"), "failed"],
    );
  });

  it("is ended when it takes too long; the time that a person or an answer takes does not count", async () => {
    const slow = rig(() => new Promise(() => {}), { timeoutMs: 30 });
    const one = await slow.runtime.launch(request());
    const late = await slow.runtime.wait(one.runId);
    assert.ok(late.status === "failed" && /too long/.test(late.reason));
    assert.equal(slow.opened[0]?.disposed, 1);

    const asking = rig(
      async (opened) => {
        opened.request.on({ type: "waiting", waiting: true });
        await pause(120);
        opened.request.on({ type: "waiting", waiting: false });
        return "{}";
      },
      { timeoutMs: 60 },
    );
    const other = await asking.runtime.launch(request());
    assert.equal((await asking.runtime.wait(other.runId)).status, "completed");
  });

  it("asks a question, waits for its answer, and says pending while it works", async () => {
    const { runtime } = rig(
      async (one) => {
        const { details } = await use(one, "ask_about_task", { question: "Which scope?" });
        await pause(60);
        return JSON.stringify(details);
      },
      { patienceMs: 20 },
    );
    const { runId } = await runtime.launch(request());
    const asked = await runtime.wait(runId);
    assert.ok(asked.status === "question" && asked.question === "Which scope?");
    assert.deepEqual(await runtime.wait(runId), asked, "it is there until it is answered");
    await assert.rejects(runtime.reply(runId, "other", "x"), /no question/);
    await runtime.reply(runId, asked.requestId, "All of it");
    assert.equal((await runtime.wait(runId)).status, "pending");
    const done = await runtime.ended(runId);
    assert.ok(done.status === "completed");
    assert.deepEqual(done.report, { answer: "All of it" });
  });

  it("a repair goes on in the same session, and what it spends adds to the same allowance", async () => {
    const { runtime, opened } = rig(async (one) => {
      one.request.on({ type: "usage", tokens: 60, cached: 10, cost: 0.01 });
      return "{}";
    });
    const { runId } = await runtime.launch(request({ tokenCap: 60 }));
    const first = await runtime.wait(runId);
    assert.deepEqual([first.status, first.usage], ["completed", { tokens: 60, cost: 0.01 }]);
    assert.deepEqual(await runtime.repair(runId, [{ path: "$.ok", message: "is required" }]), {
      runId,
    });
    const second = await runtime.wait(runId);
    assert.deepEqual([second.status, second.usage?.tokens], ["completed", 120]);
    assert.equal(opened.length, 1);
    assert.match(opened[0]?.said[1] ?? "", /\$\.ok: is required/);
  });

  it("past its limit it is asked once for its report, and a finished one is kept", async () => {
    const past = (words: string | undefined) =>
      rig(async (one, text) => {
        one.request.on({ type: "usage", tokens: 200, cached: 0 });
        // The limit ended the first answer; what it says when it is asked is its report.
        if (/calls are over/.test(text) && words !== undefined) return words;
        return new Promise(() => {});
      });
    const told = past('{"found":"half"}');
    const run = await told.runtime.launch(request({ tokenCap: 100 }));
    const kept = await told.runtime.ended(run.runId);
    assert.ok(kept.status === "completed");
    assert.deepEqual(kept.report, { found: "half" });
    assert.equal(told.opened[0]?.said.length, 2);

    const silent = past(undefined);
    const { runId } = await silent.runtime.launch(request({ tokenCap: 100 }));
    const none = await silent.runtime.ended(runId);
    assert.ok(none.status === "failed" && /limit of 150 tokens/.test(none.reason));
    assert.equal(silent.opened[0]?.said.length, 2);
    assert.equal(silent.opened[0]?.disposed, 1);
    await assert.rejects(silent.runtime.repair(runId, []), /has ended/);
  });

  it("near its limit it reads no more and is told to answer with what it has", async () => {
    const heard: (string | undefined)[] = [];
    const { runtime } = rig(async (one) => {
      for (const tokens of [50, 30]) {
        one.request.on({ type: "usage", tokens, cached: 0 });
        heard.push(one.request.refuse("read", { path: "a.csv" }));
      }
      return "{}";
    });
    const { runId } = await runtime.launch(request({ tokenCap: 100 }));
    assert.equal((await runtime.ended(runId)).status, "completed");
    assert.equal(heard[0], undefined);
    assert.match(heard[1] ?? "", /Give your report now/);
  });

  it("counts what several calls of one answer bring before the model says what it used", async () => {
    const heard: (string | undefined)[] = [];
    const { runtime } = rig(async (one) => {
      for (const id of ["1", "2"]) {
        heard.push(one.request.refuse("read", { path: "a.csv" }));
        one.request.on({ type: "tool_start", id, name: "read", input: { path: "a.csv" } });
        const result = { content: [{ type: "text", text: "x".repeat(400) }] };
        one.request.on({ type: "tool_end", id, name: "read", result, isError: false });
      }
      return "{}";
    });
    await runtime.ended((await runtime.launch(request({ tokenCap: 150 }))).runId);
    assert.equal(heard[0], undefined);
    assert.match(heard[1] ?? "", /Give your report now/);
  });

  it("keeps what it looked at and each raise of thinking; the trace is told what it did", async () => {
    const { runtime, told } = rig(async (one) => {
      one.request.on({ type: "tool_start", id: "1", name: "read", input: { path: "a.csv" } });
      one.request.on({
        type: "tool_end",
        id: "1",
        name: "read",
        result: { details: { revision: "sha256:a" }, content: [{ text: "the words of the file" }] },
        isError: false,
      });
      one.request.on({ type: "tool_start", id: "2", name: "ask_about_task", input: {} });
      await use(one, "raise_thinking", { level: "medium", reason: "a closer look" });
      await assert.rejects(
        use(one, "raise_thinking", { level: "high", reason: "more" }),
        /ceiling/,
      );
      return "{}";
    });
    const { runId } = await runtime.launch(request());
    const done = await runtime.wait(runId);
    assert.deepEqual(done.used, [{ tool: "read", item: "a.csv", revision: "sha256:a" }]);
    assert.deepEqual(done.thinkingRaised, [{ from: "low", to: "medium", reason: "a closer look" }]);
    assert.equal(told.length, 1);
    assert.doesNotMatch(JSON.stringify([done.used, told]), /the words of the file/);
  });

  it("its instructions open its first message too: a provider may drop them from the system prompt", async () => {
    const { runtime, opened } = rig(async () => "{}");
    await runtime.ended((await runtime.launch(request({ brief: "the brief" }))).runId);
    const [one] = opened;
    assert.ok(one?.said[0]?.startsWith(one.request.instructions));
    assert.match(one?.said[0] ?? "", /the brief$/);
    await assert.rejects(runtime.launch(request({ model: undefined as never })), /no model/);
  });
});
