import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import * as c from "@kinquiria/core";
import { DelegationService, tokenCap } from "../dist/delegation/service.js";
import { PiSubagentsRuntime } from "../dist/delegation/pi-subagents.js";
import { ORCHESTRATOR_PROMPT } from "../dist/delegation/prompt.js";
const base = { ok: true, artifactIds: [], claimIds: [], derivationIds: [], checksRun: [], checksFailed: [] };
const req = { posture: "analyst", brief: "bounded", model: "p/m", thinking: "low", background: false, context: "fresh", cwd: "/tmp" };
const review = { ...base, judgements: [{ subject: { kind: "claim", id: "C", revision: "r" }, dimension: "semantic-support", outcome: "pass", reason: "source", limitations: [] }], separation: { exposure: "blind", contextSeparated: true, sameModelFamily: "unknown" } };
function scratch(t) { const root = mkdtempSync(join(tmpdir(), "gs-conformance-")); t.after(() => rmSync(root, { recursive: true, force: true })); return root; }
test("every agent contains one complete valid JSON report example", () => {
  for (const posture of Object.keys(c.SUBAGENT_REPORT_SCHEMAS)) {
    const text = readFileSync(new URL(`../agents/${posture}.md`, import.meta.url), "utf8");
    const examples = [...text.matchAll(/```json\n([\s\S]*?)\n```/g)];
    assert.equal(examples.length, 1, posture);
    const name = ["reader", "analyst"].includes(posture) ? "worker" : posture;
    const validator = c[`validate${name[0].toUpperCase()}${name.slice(1)}Report`];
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
  const runtime = new PiSubagentsRuntime(events, async (name) => name === "bg_wait" ? { details: { completions: [{ runId: "reader", success: true, results: [{ structuredOutput: base }] }] } } : { details: { pending: [] } });
  t.after(() => runtime.dispose());
  for (const posture of Object.keys(c.SUBAGENT_REPORT_SCHEMAS)) await runtime.launch({ ...req, posture, tokenCap: 10 });
  for (const call of calls.filter(x => x.method === "spawn")) assert.deepEqual(call.params.outputSchema, c.SUBAGENT_REPORT_SCHEMAS[call.params.agent]);
  assert.equal((await runtime.repair("reader", [{ path: "$.nextStep", message: "nonempty" }], "/tmp/repair.json")).runId, "resumed");
  assert.equal(calls.filter(x => x.method === "spawn").length, 7);
  assert.equal(calls.find(x => x.method === "resume").params.id, "reader");
  tokens = 10;
  const failed = await runtime.wait("reader");
  assert.equal(failed.status, "failed"); assert.match(failed.reason, /token cap 10/);
  assert.ok(calls.some(x => x.method === "stop" && x.params.id === "reader"));
});

// capability_call (#242): which tools a model can reach without them being declared.
const pkgUrl = new URL("../package.json", import.meta.url);
const EXTENSION_FILES = JSON.parse(readFileSync(pkgUrl, "utf8")).pi.extensions;
// A read-only tool that is registered `deferred` is the only kind capability_call can run. Adding or removing one is a decision.
const REACHABLE_READ_ONLY = [
  "library_author_proposals", "library_bibliometrics", "library_candidates", "library_keyword_candidates", "library_keyword_groups",
  "library_list_libraries", "library_network", "library_network_export", "library_plan_acquisition", "library_reference_tree",
  "library_search_across", "library_taxonomy", "ledger_drift", "ledger_findings", "ledger_impact", "ledger_lineage", "ledger_stale",
  "orcid_lookup", "scout_check_refs", "workspace_neighbors", "workspace_read", "workspace_search",
  "project_describe", "proposal_list", "library_equivalence_queue",
];
async function everyExtension() {
  const tools = new Map(); let active = new Set(); const executed = [];
  const pi = {
    registerTool(tool) {
      const execute = tool.execute;
      tools.set(tool.name, { ...tool, execute: (...args) => { executed.push(tool.name); return execute(...args); } });
      if (tool.defaultActive !== false && (tool.exposure ?? "direct") !== "deferred") active.add(tool.name);
    },
    getAllTools: () => [...tools.values()].map(({ name, description, parameters, annotations, exposure }) => ({ name, description, parameters, annotations, exposure: exposure ?? "direct" })),
    getActiveTools: () => [...active], setActiveTools(names) { active = new Set(names.filter((n) => tools.has(n))); },
    on() {}, events: { on: () => () => {}, emit() {} }, registerCommand() {}, registerFlag() {}, registerProvider() {}, registerMessageRenderer() {}, sendMessage() {},
  };
  for (const file of EXTENSION_FILES) await (await import(new URL(`../${file}`, import.meta.url))).default(pi);
  // What Pi's ctx.executeTool allows: an active direct tool, or a registered deferred one (core/agent-session.js _getCallableTools).
  const ctx = { async executeTool(name, args) {
    const tool = tools.get(name); const callable = tool && ((tool.exposure ?? "direct") === "deferred" || active.has(name));
    if (!callable) return { result: { content: [{ type: "text", text: `Tool ${name} not found` }] }, isError: true };
    return { result: { content: [{ type: "text", text: "ran" }] }, isError: false, name, args };
  } };
  return { tools, pi, ctx, executed, active: () => active };
}
test("capability_call reaches exactly the read-only tools registered deferred, all of them capabilities", async () => {
  const { tools } = await everyExtension();
  const deferred = [...tools.values()].filter((t) => t.exposure === "deferred");
  for (const t of deferred) {
    assert.equal(t.annotations?.readOnlyHint, true, `${t.name} is deferred, so it must declare readOnlyHint: true`);
    assert.equal(t.defaultActive, false, t.name);
  }
  assert.deepEqual(deferred.map((t) => t.name).sort(), [...REACHABLE_READ_ONLY].sort());
  const entries = await import("../dist/index.js");
  const capabilityTools = new Set(Object.entries(entries).filter(([k, v]) => /_CAPABILITIES$/.test(k) && Array.isArray(v)).flatMap(([, v]) => v.map((e) => e.tool)));
  for (const t of deferred) assert.ok(capabilityTools.has(t.name), `${t.name} is deferred but is not a capability, so nothing can name it`);
});
test("no write is reachable through capability_call: every tool that is not a deferred read-only one is refused before it runs", async () => {
  const { tools, pi, ctx, executed } = await everyExtension();
  const entries = await import("../dist/index.js");
  const all = Object.entries(entries).filter(([k, v]) => /_CAPABILITIES$/.test(k) && Array.isArray(v)).flatMap(([, v]) => v);
  const { capabilityExtension } = entries;
  capabilityExtension(all)(pi);
  const call = tools.get("capability_call");
  assert.ok(call, "capability_call is registered");
  let refused = 0; let ran = 0;
  for (const entry of all) {
    const tool = tools.get(entry.tool);
    const before = executed.filter((n) => n !== "capability_call").length;
    for (const params of [{ tool: entry.tool, arguments: {} }, { capability: entry.manifest.capability, arguments: {} }]) {
      const outcome = await call.execute("t", params, undefined, undefined, ctx).then((r) => ({ r }), (error) => ({ error }));
      const readOnly = tool?.annotations?.readOnlyHint === true;
      if (REACHABLE_READ_ONLY.includes(entry.tool)) { assert.ok(outcome.r, `${entry.tool}: ${outcome.error?.message}`); ran++; }
      else if (!readOnly) { assert.ok(outcome.error, `${entry.tool} can write and must not be reachable`); assert.match(outcome.error.message, /not read-only/, entry.tool); refused++; }
      // A read-only tool that Pi does not let ctx.executeTool call (inactive and not deferred) is refused by Pi: "not found".
      else if (outcome.error) assert.match(outcome.error.message, /not found/, entry.tool);
    }
    // The fake ctx never calls a tool's own execute; a tool running here would mean capability_call bypassed Pi.
    assert.equal(executed.filter((n) => n !== "capability_call").length, before, entry.tool);
  }
  assert.ok(ran > 0 && refused > 0, `${ran} reachable, ${refused} refused`);
  const writes = all.filter((e) => tools.get(e.tool)?.annotations?.readOnlyHint !== true);
  assert.ok(writes.length > 25, `${writes.length} tools that are not read-only were all refused`);
  // Not even once capability_describe has activated a write tool (Pi then lets ctx.executeTool call it).
  await tools.get("capability_describe").execute("d", { capability: "lit.accept" });
  await assert.rejects(call.execute("t", { tool: "library_accept_candidate", arguments: {} }, undefined, undefined, ctx), /not read-only/);
});
