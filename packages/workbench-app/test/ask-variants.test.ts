import assert from "node:assert/strict";
import { test } from "node:test";
import { MODEL_NOT_CHOSEN } from "../src/renderer/bridge/refusal.ts";
import { askVariants } from "../src/renderer/views/library/ask-variants.ts";

const fake = (answer: unknown) => {
  const calls: [string, unknown][] = [];
  const request = (async (method: string, params: unknown) => {
    calls.push([method, params]);
    if (answer instanceof Error) throw answer;
    return answer;
  }) as never;
  return { calls, request };
};

test("asking starts the task and returns its id, scoped to the library only when one is selected", async () => {
  const { calls, request } = fake({ taskId: "T-1" });
  assert.deepEqual(await askVariants(request, "fem", null), { state: "started", taskId: "T-1" });
  assert.deepEqual(await askVariants(request, "fem", "thesis"), {
    state: "started",
    taskId: "T-1",
  });
  assert.deepEqual(calls, [
    ["keywords.variants.ask", { normalForm: "fem" }],
    ["keywords.variants.ask", { normalForm: "fem", libraryId: "thesis" }],
  ]);
});

test("a model that stopped working meanwhile comes back as the reason in words, not a silent no-op", async () => {
  const refusal = Object.assign(
    new Error("agent_unavailable: No model is connected. Add one in Settings."),
    { code: "agent_unavailable" },
  );
  assert.deepEqual(await askVariants(fake(refusal).request, "fem", null), {
    state: "failed",
    reason: "No model is connected. Add one in Settings.",
  });
});

test("any other refusal is shown as a failure with the server's words", async () => {
  const outcome = await askVariants(
    fake(
      Object.assign(new Error("not_found: No source in this scope prints that keyword."), {
        code: "not_found",
      }),
    ).request,
    "fem",
    "thesis",
  );
  assert.deepEqual(outcome, {
    state: "failed",
    reason: "No source in this scope prints that keyword.",
  });
});

test("that no model was chosen is said with the one sentence that carries the link to Settings", async () => {
  const refusal = Object.assign(new Error("model_not_chosen: anything"), {
    code: "model_not_chosen",
  });
  assert.deepEqual(await askVariants(fake(refusal).request, "fem", null), {
    state: "failed",
    reason: MODEL_NOT_CHOSEN,
  });
});
