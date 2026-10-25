import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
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

test("final guard stops at 115k watchdog-visible reported tokens", () => {
  const dir = mkdtempSync(join(tmpdir(), "gs-e2e-rerun-guard-"));
  const saved = process.env.GS_E2E_EVENTS;
  try {
    process.env.GS_E2E_EVENTS = join(dir, "events.jsonl");
    writeFileSync(process.env.GS_E2E_EVENTS, `${JSON.stringify({ kind: "assistant", usage: { totalTokens: 115000 } })}\n`);
    const hooks = {}; let aborted = 0; let shutdown = 0;
    observe({ on: (name, fn) => { hooks[name] = fn; }, events: { on: () => () => {} }, getThinkingLevel: () => "low" });
    const ctx = { model: { provider: "nan", id: "glm5.3-flash" }, abort: () => { aborted++; }, shutdown: () => { shutdown++; }, sessionManager: { getSessionId: () => "test" } };
    assert.throws(() => hooks.before_provider_request({ payload: {} }, ctx), /policy\/budget stop/);
    assert.equal(aborted, 1);
    assert.equal(shutdown, 1);
    assert.equal(readFileSync(process.env.GS_E2E_EVENTS, "utf8").trim().split("\n").length, 1);
  } finally {
    if (saved === undefined) delete process.env.GS_E2E_EVENTS; else process.env.GS_E2E_EVENTS = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("final guard permits requests below 115k without resetting the usage stream", () => {
  const dir = mkdtempSync(join(tmpdir(), "gs-e2e-final-guard-"));
  const saved = process.env.GS_E2E_EVENTS;
  try {
    process.env.GS_E2E_EVENTS = join(dir, "events.jsonl");
    const prior = `${JSON.stringify({ kind: "assistant", usage: { totalTokens: 114999 } })}\n`;
    writeFileSync(process.env.GS_E2E_EVENTS, prior);
    const hooks = {};
    observe({ on: (name, fn) => { hooks[name] = fn; }, events: { on: () => () => {} }, getThinkingLevel: () => "low" });
    const ctx = { model: { provider: "nan", id: "glm5.3-flash" }, abort: () => assert.fail("premature abort"), shutdown: () => assert.fail("premature shutdown"), sessionManager: { getSessionId: () => "test" } };
    hooks.before_provider_request({ payload: {} }, ctx);
    const text = readFileSync(process.env.GS_E2E_EVENTS, "utf8");
    assert.ok(text.startsWith(prior));
    assert.equal(JSON.parse(text.trim().split("\n")[1]).kind, "request");
  } finally {
    if (saved === undefined) delete process.env.GS_E2E_EVENTS; else process.env.GS_E2E_EVENTS = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every assistant usage appends in the parent watchdog schema without message bodies", () => {
  const dir = mkdtempSync(join(tmpdir(), "gs-e2e-rerun-usage-"));
  const saved = process.env.GS_E2E_EVENTS;
  try {
    process.env.GS_E2E_EVENTS = join(dir, "events.jsonl");
    writeFileSync(process.env.GS_E2E_EVENTS, "{\"prior\":true}\n");
    const hooks = {};
    observe({ on: (name, fn) => { hooks[name] = fn; }, events: { on: () => () => {} } });
    const ctx = { sessionManager: { getSessionId: () => "child-or-parent" } };
    hooks.message_end({ message: { role: "user", content: "discard" } }, ctx);
    hooks.message_end({ message: { role: "assistant", model: "glm5.3-flash", content: "discard", usage: { totalTokens: 123, input: 100, output: 23 }, stopReason: "stop" } }, ctx);
    const rows = readFileSync(process.env.GS_E2E_EVENTS, "utf8").trim().split("\n").map(JSON.parse);
    assert.deepEqual(rows[0], { prior: true });
    assert.equal(rows.length, 2);
    assert.equal(rows[1].kind, "assistant");
    assert.deepEqual(rows[1].usage, { totalTokens: 123, input: 100, output: 23 });
    assert.equal(rows[1].tokens, 123);
    assert.equal(JSON.stringify(rows).includes("discard"), false);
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

test("the orchestrator marker is a real, non-empty line of the prompt", async () => {
  const { ORCHESTRATOR_MARKER } = await import("./observe.mjs");
  assert.ok(ORCHESTRATOR_MARKER.length > 10);
  assert.equal("a child system prompt about a scout".includes(ORCHESTRATOR_MARKER), false);
});
