import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { type AskModel, type ModelRegistryLike, modelCaller, NestedRuntime } from "./nested.js";
import type { TaskContract } from "./runtime.js";
import { DelegationService } from "./service.js";

const dir = mkdtempSync(join(tmpdir(), "nested-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const contract: TaskContract = {
  system: "Say ok.",
  schema: { type: "object" },
  validate: (value) =>
    (value as { ok?: unknown } | null)?.ok === true
      ? []
      : [{ path: "$.ok", message: "is required" }],
};
const task = (
  service: DelegationService,
  brief = "Look.",
  model = "p/m",
  shape: TaskContract = contract,
) =>
  service.delegate({
    posture: "reviewer",
    brief,
    model,
    thinking: "high",
    context: "fresh",
    background: true,
    cwd: dir,
    personApprovedOverride: true,
    contract: shape,
  }) as Promise<{ runId: string }>;
const service = (ask: AskModel, timeout?: number) =>
  new DelegationService(new NestedRuntime(ask, timeout), { ceiling: "medium", artifactDir: dir });

describe("a delegated task without tools", () => {
  it("runs apart with its model, its instruction and the ceiling of thinking", async () => {
    const asked: Parameters<AskModel>[0][] = [];
    const one = service(async (request) => {
      asked.push(request);
      return { text: '```json\n{"ok":true}\n```', tokens: 12, cost: 0.5 };
    });
    const { runId } = await task(one);
    assert.deepEqual(await one.wait(runId), {
      status: "completed",
      report: { ok: true },
      usage: { tokens: 12, cost: 0.5 },
    });
    assert.equal(asked[0]?.model, "p/m");
    assert.equal(asked[0]?.thinking, "medium");
    assert.match(asked[0]?.system ?? "", /Say ok\.[\s\S]*JSON Schema/);
    assert.equal(asked[0]?.user, "Look.");
  });

  it("asks once more with what was wrong, adds up what both used, and then gives up", async () => {
    const users: string[] = [];
    const answers = ["not json", '{"ok":true}', "{}", "{}"];
    const one = service(async ({ user }) => {
      users.push(user);
      return { text: answers[users.length - 1] as string, tokens: 10 };
    });
    const repaired = await one.wait((await task(one)).runId);
    assert.equal(repaired.status, "completed");
    assert.deepEqual(repaired.usage, { tokens: 20 });
    assert.match(users[1] ?? "", /\$\.ok: is required[\s\S]*"not json"/);
    const lost = await one.wait((await task(one)).runId);
    assert.equal(lost.status, "failed");
    assert.deepEqual(lost.usage, { tokens: 20 });
    assert.equal(users.length, 4);
    assert.ok(readdirSync(dir).length > 0, "the invalid answers are kept");
  });

  it("a field of its own does not lose an answer whose shape is closed", async () => {
    const answers = ['{"ok":"yes","ok_note":null,"score":9}'];
    const one = service(async () => ({ text: answers.shift() as string, tokens: 10 }));
    const closed: TaskContract = {
      system: "Say ok.",
      schema: {
        type: "object",
        properties: { ok: { type: "string" } },
        required: ["ok"],
        additionalProperties: false,
      },
      validate: (value) =>
        JSON.stringify(value) === '{"ok":"yes"}' ? [] : [{ path: "$", message: "is not closed" }],
    };
    const done = await one.wait((await task(one, "Look.", "p/m", closed)).runId);
    assert.deepEqual(done, { status: "completed", report: { ok: "yes" }, usage: { tokens: 10 } });
  });

  it("says why it has no answer: a failure, no end, too long, stopped", async () => {
    const reason = async (ask: AskModel, timeout?: number, stop = false) => {
      const one = service(ask, timeout);
      const { runId } = await task(one);
      const waiting = one.wait(runId);
      if (stop) setTimeout(() => one.stop(runId), 5);
      const result = await waiting;
      return result.status === "failed" ? result.reason : result.status;
    };
    const hang: AskModel = ({ signal }) =>
      new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    assert.equal(
      await reason(async () => {
        throw new Error("The model failed to answer.");
      }),
      "The model failed to answer.",
    );
    assert.match(await reason(async () => ({ tokens: 1 })), /did not finish/);
    // AbortSignal.timeout does not keep the process alive by itself.
    const alive = setTimeout(() => {}, 2000);
    assert.match(await reason(hang, 20), /too long/);
    clearTimeout(alive);
    assert.match(await reason(hang, undefined, true), /stopped/);
  });

  it("makes five calls at once at most, over all that is running", async () => {
    let now = 0;
    let most = 0;
    const one = service(async () => {
      most = Math.max(most, ++now);
      await new Promise((resolve) => setTimeout(resolve, 5));
      now--;
      return { text: '{"ok":true}', tokens: 1 };
    });
    const runs = await Promise.all(Array.from({ length: 12 }, () => task(one)));
    const results = await Promise.all(runs.map(({ runId }) => one.wait(runId)));
    assert.ok(results.every((result) => result.status === "completed"));
    assert.equal(most, 5);
  });
});

describe("the call to a model of the session", () => {
  const registry = (
    model: object | undefined,
    result: () => Promise<unknown>,
    seen: unknown[] = [],
  ): ModelRegistryLike =>
    ({
      find: () => model,
      streamSimple: (...args: unknown[]) => {
        seen.push(args);
        return { result };
      },
    }) as unknown as ModelRegistryLike;
  const request = {
    model: "p/a/b",
    thinking: "low" as const,
    system: "S",
    user: "U",
    signal: new AbortController().signal,
  };
  const answer = async () => ({
    stopReason: "stop",
    content: [{ type: "text", text: "hi" }],
    usage: { totalTokens: 7, cost: { total: 0 } },
  });

  it("reads the text and what it used; a zero price is not known, not free", async () => {
    const seen: unknown[][] = [];
    const ask = modelCaller(registry({ reasoning: true, maxTokens: 100 }, answer, seen));
    assert.deepEqual(await ask(request), { text: "hi", tokens: 7 });
    const options = seen[0]?.[2] as { maxTokens: number; reasoning: string; sessionId: string };
    assert.equal(options.maxTokens, 100);
    assert.equal(options.reasoning, "low");
    assert.match(options.sessionId, /^kinquiria-nested-/);
  });

  it("never repeats what the provider said, and does not send what cannot fit", async () => {
    const failing = modelCaller(
      registry({}, async () => {
        throw new Error("https://host/?key=abc 500");
      }),
    );
    await assert.rejects(failing(request), { message: "The model failed to answer." });
    await assert.rejects(modelCaller(registry(undefined, answer))(request), /not available/);
    const small = modelCaller(registry({ contextWindow: 10 }, answer));
    await assert.rejects(small({ ...request, user: "x".repeat(100) }), /does not fit/);
  });
});
