import assert from "node:assert/strict";
import { test } from "node:test";
import { nestedAnswerText, nestedCallOptions, nestedRequest } from "./nested-model-call.js";

test("a nested call is its own one-shot conversation", () => {
  const a = nestedCallOptions();
  const b = nestedCallOptions();
  assert.equal(a.cacheRetention, "none");
  assert.match(a.sessionId, /^kinquiria-nested-[0-9a-f-]{36}$/);
  assert.notEqual(a.sessionId, b.sessionId);
});

test("the answer is its text; thinking is left out, anything else is not an answer", () => {
  const text = (t: string) => ({ type: "text", text: t });
  assert.equal(nestedAnswerText({ stopReason: "stop", content: [text("a"), text("b")] }), "ab");
  assert.equal(
    nestedAnswerText({ stopReason: "stop", content: [{ type: "thinking" }, text("{}")] }),
    "{}",
  );
  assert.equal(nestedAnswerText({ stopReason: "length", content: [text("a")] }), undefined);
  assert.equal(
    nestedAnswerText({ stopReason: "stop", content: [text("a"), { type: "toolCall" }] }),
    undefined,
  );
  assert.equal(
    nestedAnswerText({ stopReason: "stop", content: [{ type: "thinking" }] }),
    undefined,
  );
  assert.equal(nestedAnswerText({ stopReason: "stop", content: [text("  ")] }), undefined);
});

test("the instruction reaches the model also when a provider drops the system prompt", () => {
  const request = nestedRequest("Answer in JSON.", "The work: Paper 1", 42);
  assert.equal(request.systemPrompt, "Answer in JSON.");
  assert.equal(request.messages.length, 1);
  assert.equal(request.messages[0]?.role, "user");
  assert.equal(request.messages[0]?.timestamp, 42);
  const text = request.messages[0]?.content[0]?.text ?? "";
  assert.ok(text.startsWith("Answer in JSON."));
  assert.ok(text.endsWith("The work: Paper 1"));
});
