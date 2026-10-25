import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import observe from "./observe.mjs";

test("budget guard aborts and shuts down rather than relying on a thrown hook error", () => {
  const dir = mkdtempSync(join(tmpdir(), "gs-e2e-guard-"));
  const saved = process.env.GS_E2E_EVENTS;
  try {
    process.env.GS_E2E_EVENTS = join(dir, "events.jsonl");
    writeFileSync(process.env.GS_E2E_EVENTS, `${JSON.stringify({ tokens: 280000 })}\n`);
    const hooks = {}; let aborted = 0; let shutdown = 0;
    observe({ on: (name, fn) => { hooks[name] = fn; }, events: { on: () => () => {} }, getThinkingLevel: () => "low" });
    const ctx = { model: { provider: "nan", id: "glm5.3-flash" }, abort: () => { aborted++; }, shutdown: () => { shutdown++; }, sessionManager: { getSessionId: () => "test" } };
    try { hooks.before_provider_request({ payload: {} }, ctx); } catch { /* Pi catches handler errors. */ }
    assert.equal(aborted, 1);
    assert.equal(shutdown, 1);
  } finally {
    if (saved === undefined) delete process.env.GS_E2E_EVENTS; else process.env.GS_E2E_EVENTS = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("experiment blocks model retries of a delegation case", () => {
  const hooks = {};
  observe({ on: (name, fn) => { hooks[name] = fn; }, events: { on: () => () => {} } });
  const e = { toolName: "review_panel", input: {} };
  assert.equal(hooks.tool_call(e), undefined);
  assert.deepEqual(hooks.tool_call(e), { block: true, reason: "Experiment permits one launch per case, not retries", terminate: true });
});
