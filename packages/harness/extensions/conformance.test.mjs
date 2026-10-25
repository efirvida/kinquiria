import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import * as c from "@gentle-science/core";
import { DelegationService, tokenCap } from "../dist/delegation/service.js";
import { PiSubagentsRuntime } from "../dist/delegation/pi-subagents.js";
import { ORCHESTRATOR_PROMPT } from "../dist/delegation/prompt.js";
const base = { ok: true, artifactIds: [], claimIds: [], derivationIds: [], checksRun: [], checksFailed: [] };
const req = { posture: "worker", brief: "bounded", model: "p/m", thinking: "low", background: false, context: "fresh", cwd: "/tmp" };
const review = { ...base, judgements: [{ subject: { kind: "claim", id: "C", revision: "r" }, dimension: "semantic-support", outcome: "pass", reason: "source", limitations: [] }], separation: { exposure: "blind", contextSeparated: true, sameModelFamily: "unknown" } };
function scratch(t) { const root = mkdtempSync(join(tmpdir(), "gs-conformance-")); t.after(() => rmSync(root, { recursive: true, force: true })); return root; }
test("every agent contains one complete valid JSON report example", () => {
  for (const posture of Object.keys(c.SUBAGENT_REPORT_SCHEMAS)) {
    const text = readFileSync(new URL(`../agents/${posture}.md`, import.meta.url), "utf8");
    const examples = [...text.matchAll(/```json\n([\s\S]*?)\n```/g)];
    assert.equal(examples.length, 1, posture);
    const validator = c[`validate${posture[0].toUpperCase()}${posture.slice(1)}Report`];
    assert.deepEqual(validator(JSON.parse(examples[0][1])), [], posture);
    assert.match(text, /Required fields:/);
  }
});
test("token-cap configuration defaults to 40k and rejects invalid limits", () => {
  assert.equal(tokenCap("40000"), 40000);
  assert.equal(tokenCap("10"), 10);
  for (const v of ["0", "-1", "no", "1.5", "Infinity"]) assert.throws(() => tokenCap(v), /positive safe integer/);
});
test("one same-child repair, cached terminal failure with raw evidence; no fresh launch", async t => {
  const root = scratch(t); let launches = 0; let repairs = 0; let valid = false;
  const runtime = { launch: async () => ({ runId: String(++launches) }), wait: async () => ({ status: "completed", report: valid ? base : { ...base, nextStep: "" } }), repair: async (id, problems, output) => { assert.equal(id, "1"); assert.ok(problems.length); assert.ok(output.endsWith(".json")); repairs++; return { runId: "continued" }; }, reply: async () => {}, status: async () => ({}) };
  const service = new DelegationService(runtime, { ceiling: "medium", artifactDir: root });
  const failed = await service.delegate(req);
  assert.equal(failed.status, "failed"); assert.ok(failed.problems.length); assert.ok(failed.reportPath);
  assert.equal(JSON.parse(readFileSync(failed.reportPath, "utf8")).nextStep, "");
  assert.deepEqual(await service.wait("1"), failed); assert.equal(repairs, 1); assert.equal(launches, 1);
  await assert.rejects(service.delegate(req), /identical.*person-approved/);
  valid = true;
  assert.equal((await service.delegate({ ...req, personApprovedOverride: true })).status, "completed");
  assert.match(ORCHESTRATOR_PROMPT, /never relaunch the same task/i);
});
test("a repaired report can succeed; unsupported repair fails closed", async t => {
  const root = scratch(t); let repaired = false;
  const runtime = { launch: async () => ({ runId: "r" }), wait: async () => ({ status: "completed", report: repaired ? base : {} }), repair: async () => { repaired = true; return { runId: "r2" }; }, reply: async () => {}, status: async () => ({}) };
  assert.equal((await new DelegationService(runtime, { ceiling: "medium", artifactDir: root }).delegate(req)).status, "completed");
  repaired = false; delete runtime.repair;
  const failed = await new DelegationService(runtime, { ceiling: "medium", artifactDir: root }).delegate(req);
  assert.equal(failed.status, "failed"); assert.ok(failed.problems.length);
});
test("panels retain valid reviewers, judge with two, fail without judge with fewer", async t => {
  for (const count of [2, 3]) {
    const root = scratch(t); const calls = [];
    const runtime = { launch: async r => { calls.push(r); return { runId: String(calls.length) }; }, wait: async id => ({ status: "completed", report: id === "1" ? {} : calls[Number(id)-1].posture === "judge" ? { ...base, items: [] } : review }), reply: async () => {}, status: async () => ({}) };
    const result = await new DelegationService(runtime, { ceiling: "medium", artifactDir: root }).panel({ posture: "verifier", brief: "check", subjects: [review.judgements[0].subject], models: Array.from({length: count}, (_, i) => `m${i}`), cwd: root });
    assert.equal(result.status, "failed"); assert.equal(result.failures.length, 1);
    assert.equal(calls.filter(r => r.posture === "judge").length, count === 3 ? 1 : 0);
    if (count === 3) assert.equal(result.files.length, 3);
  }
});
test("panel-specific invalid exposure retains other valid reports", async t => {
  const root = scratch(t); const calls = [];
  const runtime = { launch: async r => { calls.push(r); return { runId: String(calls.length) }; }, wait: async id => ({ status: "completed", report: calls[Number(id)-1].posture === "judge" ? { ...base, items: [] } : id === "1" ? { ...review, separation: { ...review.separation, exposure: "exposed" } } : review }), reply: async () => {}, status: async () => ({}) };
  const result = await new DelegationService(runtime, { ceiling: "medium", artifactDir: root }).panel({ posture: "verifier", brief: "check", subjects: [review.judgements[0].subject], models: ["a", "b", "c"], cwd: root });
  assert.equal(result.status, "failed"); assert.equal(result.failures.length, 1); assert.equal(result.files.length, 3);
});
test("background token monitors stop at the cap without a wait, and repair shares the allowance", async t => {
  const calls = []; const handlers = new Map(); let tokens = 6;
  const events = { on: (n,f) => { handlers.set(n,f); return () => handlers.delete(n); }, emit: (n,p) => {
    calls.push(p);
    const data = p.method === "spawn" ? { details: { runId: "initial" } } : p.method === "resume" ? { details: { runId: "repair" } } : p.method === "status" ? { details: { totalTokens: tokens } } : {};
    handlers.get(`subagents:rpc:v1:reply:${p.requestId}`)({ version: 1, requestId: p.requestId, success: true, data });
  } };
  const runtime = new PiSubagentsRuntime(events, async () => ({ details: { pending: [] } }));
  t.after(() => runtime.dispose());
  await runtime.launch({ ...req, tokenCap: 10 });
  await runtime.repair("initial", [{ path: "$", message: "invalid" }], "/tmp/unused-repair.json");
  tokens = 4;
  await delay(1100);
  assert.equal(calls.filter(x => x.method === "stop" && x.params.id === "repair").length, 1);
  assert.equal((await runtime.wait("repair")).status, "failed");
  await assert.rejects(runtime.repair("repair", [], "/tmp/unused.json"), /token cap/);
});
test("a refused native stop still returns a token-cap failure, not an exception", async t => {
  const handlers = new Map();
  const events = { on: (n,f) => { handlers.set(n,f); return () => handlers.delete(n); }, emit: (n,p) => {
    handlers.get(`subagents:rpc:v1:reply:${p.requestId}`)({ version: 1, requestId: p.requestId, success: p.method !== "stop", data: p.method === "spawn" ? { details: { runId: "r" } } : { details: { totalTokens: 40000 } } });
  } };
  const runtime = new PiSubagentsRuntime(events, async () => { throw Error("must not wait"); });
  t.after(() => runtime.dispose());
  await runtime.launch(req);
  const result = await runtime.wait("r");
  assert.equal(result.status, "failed"); assert.match(result.reason, /token cap 40000.*stop unconfirmed/);
});
test("failed judge retains valid panel files and reviewer failures", async t => {
  const root = scratch(t); let n = 0;
  const runtime = { launch: async () => ({ runId: String(++n) }), wait: async id => ({ status: "completed", report: id === "1" || id === "4" ? {} : review }), reply: async () => {}, status: async () => ({}) };
  const result = await new DelegationService(runtime, { ceiling: "medium", artifactDir: root }).panel({ posture: "verifier", brief: "check", subjects: [review.judgements[0].subject], models: ["a", "b", "c"], cwd: root });
  assert.equal(result.status, "failed"); assert.equal(result.files.length, 2); assert.equal(result.failures.length, 2); assert.ok(result.reportPath);
});
test("repair questions retain the public owned id and forward replies to the continuation", async t => {
  const root = scratch(t); let repaired = false; let replied;
  const runtime = { launch: async () => ({ runId: "r" }), wait: async () => repaired ? { status: "question", runId: "r2", requestId: "q", question: "scope?" } : { status: "completed", report: {} }, repair: async () => { repaired = true; return { runId: "r2" }; }, reply: async (...args) => { replied = args; }, status: async () => ({}) };
  const service = new DelegationService(runtime, { ceiling: "medium", artifactDir: root });
  const question = await service.delegate(req);
  assert.equal(question.runId, "r");
  await service.reply(question.runId, "q", "scope");
  assert.deepEqual(replied, ["r2", "q", "scope"]);
});
test("adapter sends every exact posture schema and resumes without spawn; caps reported tokens", async t => {
  scratch(t); const calls = []; const handlers = new Map(); let tokens = 0;
  const events = { on: (n,f) => { handlers.set(n,f); return () => handlers.delete(n); }, emit: (n,p) => { calls.push(p); handlers.get(`subagents:rpc:v1:reply:${p.requestId}`)({ version: 1, requestId: p.requestId, success: true, data: p.method === "spawn" || p.method === "resume" ? { details: { runId: p.method === "resume" ? "resumed" : p.params.agent } } : p.method === "status" ? { details: { totalTokens: tokens } } : {} }); } };
  const runtime = new PiSubagentsRuntime(events, async (name) => name === "bg_wait" ? { details: { completions: [{ runId: "worker", success: true, results: [{ structuredOutput: base }] }] } } : { details: { pending: [] } });
  t.after(() => runtime.dispose());
  for (const posture of Object.keys(c.SUBAGENT_REPORT_SCHEMAS)) await runtime.launch({ ...req, posture, tokenCap: 10 });
  for (const call of calls.filter(x => x.method === "spawn")) assert.deepEqual(call.params.outputSchema, c.SUBAGENT_REPORT_SCHEMAS[call.params.agent]);
  assert.equal((await runtime.repair("worker", [{ path: "$.nextStep", message: "nonempty" }], "/tmp/repair.json")).runId, "resumed");
  assert.equal(calls.filter(x => x.method === "spawn").length, 6);
  assert.equal(calls.find(x => x.method === "resume").params.id, "worker");
  tokens = 10;
  const failed = await runtime.wait("worker");
  assert.equal(failed.status, "failed"); assert.match(failed.reason, /token cap 10/);
  assert.ok(calls.some(x => x.method === "stop" && x.params.id === "worker"));
});
