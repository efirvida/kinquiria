import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import { nativeLoadoutBridge, PiSubagentsRuntime } from "../dist/delegation/pi-subagents.js";
import { DelegationService } from "../dist/delegation/service.js";
import { raiseThinking } from "../dist/delegation/thinking.js";
import { CONVERSATION_PROMPT, ORCHESTRATOR_PROMPT } from "../dist/delegation/prompt.js";
import * as contracts from "@kinquiria/core";
import delegation from "./delegation.js";
import thinkingExtension from "./raise-thinking.js";
import { createDiscoverExtension } from "./discover.js";
import { createLibrary, LibraryCatalog } from "@kinquiria/library";

// Model the peer's complete child allowlist, not the parent's registered/default-active tools.
async function scoutHost(services) {
  const text = readFileSync(new URL("../agents/scout.md", import.meta.url), "utf8");
  const names = text.match(/^tools: (.*)$/m)[1].split(",").map(s => s.trim());
  const extensions = text.match(/^extensions: (.*)$/m)[1].split(",").map(s => s.trim());
  const tools = new Map(); const hooks = new Map(); let active = [];
  const pi = {
    registerTool: tool => tools.set(tool.name, tool),
    on: (event, fn) => { const list = hooks.get(event) ?? []; list.push(fn); hooks.set(event, list); },
    getAllTools: () => [...tools.values()], getActiveTools: () => active,
    setActiveTools: names => { active = names.filter(name => tools.has(name)); },
  };
  for (const path of extensions) {
    const extension = path.endsWith("/discover.js") && services ? createDiscoverExtension(services) : (await import(new URL(path, new URL("../agents/scout.md", import.meta.url)))).default;
    extension(pi);
  }
  pi.setActiveTools(names);
  const invoke = async (name, args, ctx) => {
    for (const hook of hooks.get("tool_call") ?? []) {
      const decision = hook({ toolName: name });
      if (decision?.block) throw Error(decision.reason);
    }
    assert.ok(active.includes(name), `${name} is executable in this child`);
    return (await tools.get(name).execute("child-call", args, undefined, undefined, ctx)).details;
  };
  return { pi, tools, hooks, names, invoke };
}

const scoutReads = [
  "capability_search", "capability_describe", "discover_run", "discover_get", "discover_screen", "discover_status", "discovery_search",
  "library_list_libraries", "library_search_across", "library_reference_tree", "library_keyword_groups", "library_author_proposals",
  "library_keyword_candidates", "library_bibliometrics", "library_network", "library_network_export", "library_retrieve", "library_candidates", "library_plan_acquisition",
  "workspace_search", "workspace_read", "workspace_neighbors",
];

test("scout child starts with literature and read-only library/workspace tools, including lazy tools", async () => {
  const { pi, tools } = await scoutHost();
  for (const name of scoutReads) {
    assert.ok(tools.has(name), `${name} is registered in the child, not merely in the parent`);
    assert.ok(pi.getActiveTools().includes(name), `${name} is declared before the bridge opens`);
  }
});

test("scout capability discovery cannot enable imports, expansion, downloads or library writes", async () => {
  const { pi, tools } = await scoutHost();
  const search = await tools.get("capability_search").execute("t", { namespace: "lit" });
  const listed = search.details.capabilities;
  for (const tool of ["discover_import", "discover_expand", "library_create", "library_import_folder", "discovery_acquire_fulltext", "library_run_acquisition"]) {
    assert.ok(!listed.some(c => c.tool === tool), tool);
  }
  const before = [...pi.getActiveTools()];
  for (const capability of ["lit.discover_import", "lit.discover_expand", "lit.create", "lit.import_folder", "doc.fetch", "doc.fetch_batch"]) {
    await assert.rejects(tools.get("capability_describe").execute("t", { capability }), /unknown capability/);
    assert.deepEqual(pi.getActiveTools(), before, "rejection cannot widen the child loadout");
  }
  const described = await tools.get("capability_describe").execute("t", { capability: "lit.corpus_search" });
  assert.equal(described.details.tool, "library_retrieve");
  assert.deepEqual(pi.getActiveTools(), before);
});

test("scout startup eagerly activates its closed loadout and rejects widened or Claude-prefixed writes", async () => {
  const { pi, tools, hooks, names } = await scoutHost();
  const { SCOUT_TOOLS } = await import("../dist/delegation/scout.js");
  assert.deepEqual(names, SCOUT_TOOLS, "frontmatter and executable policy must not drift");
  pi.setActiveTools(["capability_search", "capability_describe", "discover_import", "library_create"]);
  for (const hook of hooks.get("session_start") ?? []) hook();
  for (const name of scoutReads) assert.ok(pi.getActiveTools().includes(name), name);
  for (const name of pi.getActiveTools()) assert.ok(SCOUT_TOOLS.includes(name), name);
  let executions = 0;
  for (const tool of tools.values()) {
    if (SCOUT_TOOLS.includes(tool.name)) continue;
    tool.execute = async () => { executions++; };
    for (const name of [tool.name, `mcp__custom-tools__${tool.name}`]) {
      const blocked = hooks.get("tool_call").map(hook => hook({ toolName: name })).find(Boolean);
      assert.deepEqual(blocked, { block: true, reason: "Tool is outside the scout's read-only literature charter." }, name);
    }
  }
  for (const name of ["bash", "edit", "write", "delegate", "ledger_record_checks", "future_library_write"]) {
    assert.equal(hooks.get("tool_call")[0]({ toolName: name }).block, true, name);
  }
  assert.equal(executions, 0);
  assert.equal(hooks.get("tool_call")[0]({ toolName: "mcp__custom-tools__discover_run" }), undefined);
  assert.equal(hooks.get("tool_call")[0]({ toolName: "structured_output" }), undefined);
});

test("offline scout child searches, reads packets, independently screens and reads the library without admission", async t => {
  const workspace = mkdtempSync(join(tmpdir(), "gs-scout-search-"));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  createLibrary({ root: join(workspace, "lib"), id: "papers", name: "Papers", ts: "2026-10-24T12:00:00.000Z" });
  const before = LibraryCatalog.open(join(workspace, "lib")).snapshot();
  let requests = 0; let screenings = 0;
  const host = await scoutHost({ env: {}, credentialsPath: join(workspace, "absent-credentials.json"), http: { get: async url => {
    // The DOI registry check is not a provider request: it does not count against the budget.
    if (new URL(url).hostname === "doi.org") return { status: 200, headers: {}, body: '{"responseCode":1}' };
    requests++;
    return { status: 200, headers: {}, body: JSON.stringify({ meta: { count: 1 }, results: [{ id: "https://openalex.org/W1", doi: "https://doi.org/10.1000/w1", title: "Mesh evidence", display_name: "Mesh evidence", publication_year: 2020, authorships: [], abstract_inverted_index: { Mesh: [0], evidence: [1] } }] }) };
  } } });
  const run = await host.invoke("discover_run", { workspace, question: "mesh", queries: [{ query: "mesh", providers: ["openalex"] }], requestBudget: 1 });
  assert.equal(requests, 1); assert.equal(run.works.length, 1);
  const packet = await host.invoke("discover_get", { workspace, runId: run.runId });
  assert.equal(packet.works[0].abstract, "Mesh evidence");
  await host.invoke("discover_screen", { workspace, runId: run.runId, question: "mesh" }, {
    model: { id: "offline", provider: "fixture", maxTokens: 1000 },
    modelRegistry: { streamSimple: () => ({ result: async () => {
      screenings++;
      return { stopReason: "stop", content: [{ type: "text", text: JSON.stringify({ verdict: "relevant", reason: "mesh evidence" }) }] };
    } }) },
  });
  assert.equal(screenings, 1);
  const screened = await host.invoke("discover_get", { workspace, runId: run.runId });
  assert.equal(screened.works[0].judgments.agent.verdict, "relevant");
  const status = await host.invoke("discover_status", { workspace });
  assert.equal(status.runs.length, 1);
  await host.invoke("library_keyword_groups", { workspace, libraryRoot: "lib" });
  await host.invoke("workspace_search", { workspace, query: "mesh" });
  for (const name of ["discover_import", "discover_expand", "library_create", "discovery_acquire_fulltext"]) {
    await assert.rejects(host.invoke(name, { workspace, libraryRoot: "lib", keys: run.works.map(w => w.key) }), /outside the scout/);
  }
  assert.equal(requests, 1); assert.equal(screenings, 1);
  assert.equal(LibraryCatalog.open(join(workspace, "lib")).snapshot(), before, "search and rejected writes never admit or change a library source");
  assert.deepEqual(await host.invoke("discover_get", { workspace, runId: run.runId }), screened, "rejection changes no discovery data or counters");
});

const base = () => ({ ok: true, artifactIds: [], claimIds: [], derivationIds: [], checksRun: [], checksFailed: [] });
const review = () => ({ ...base(), judgements: [{ subject: { kind: "claim", id: "C-1", revision: "sha256:a" }, dimension: "semantic-support", outcome: "pass", reason: "quote", limitations: [] }], separation: { exposure: "blind", contextSeparated: true, sameModelFamily: "unknown" } });
const judge = () => ({ ...base(), items: [{ subject: { kind: "claim", id: "C-1", revision: "sha256:a" }, dimension: "semantic-support", agreements: ["R1 and R2: pass"], disagreements: [], possibleCorrelatedError: ["same evidence"], limitations: [] }] });
const launch = { posture: "analyst", brief: "bounded task", model: "p/m", thinking: "low", background: true, context: "fresh", cwd: "/tmp" };

function bus() { const e = new EventEmitter(); return { emit: (n, p) => e.emit(n, p), on: (n, f) => { e.on(n, f); return () => e.off(n, f); }, count: () => e.eventNames().length }; }

test("adapter fails clearly without the pinned peer, without leaking its tools", async () => {
  const events = bus();
  const runtime = new PiSubagentsRuntime(events, async () => { throw Error("must not execute"); }, { rpcTimeoutMs: 5 });
  await assert.rejects(runtime.launch(launch), /blocked.*pi install npm:pi-subagents@0.82.1/);
  assert.equal(events.count(), 0);
});

test("all four native delegation tools name the install command when the peer is absent", async () => {
  const tools = [];
  delegation({ registerTool: t => tools.push(t), on: () => {}, events: bus() });
  const params = [{ posture: "analyst", brief: "x", thinking: "low", background: true }, { runId: "unknown" }, { runId: "unknown", requestId: "q", message: "x" }, { posture: "verifier", brief: "x", subjects: [review().judgements[0].subject], models: ["a", "b"] }];
  const root = mkdtempSync(join(tmpdir(), "gs-missing-peer-test-"));
  try {
    const replies = await Promise.all(tools.slice(0, 4).map((tool, i) => tool.execute("t", params[i], undefined, undefined, { cwd: root })));
    for (const reply of replies) { assert.equal(reply.details.status, "blocked"); assert.match(reply.details.reason, /pi install npm:pi-subagents@0.82.1/); }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("RPC correlation, fresh background launch, capped suffix, pending question and reply", async () => {
  const events = bus(); const calls = [];
  events.on("subagents:rpc:v1:request", p => {
    calls.push(p);
    events.emit(`subagents:rpc:v1:reply:${p.requestId}`, { version: 1, requestId: p.requestId, success: true, data: p.method === "ping" ? {} : { details: { runId: "run-1" } } });
  });
  const runtime = new PiSubagentsRuntime(events, async (name, args) => {
    calls.push({ name, args });
    if (args.action === "pending") return { content: [{ type: "text", text: '- q-1: worker [run-1#0] need_decision. Reply: native hint\n  Blue or green?' }], details: { pending: [{ id: "q-1", runId: "run-1", expectsReply: true }] } };
    return { details: { status: "replied" } };
  });
  assert.deepEqual(await runtime.launch({ ...launch, model: "provider/model", thinking: "medium" }), { runId: "run-1" });
  const spawn = calls.find(c => c.method === "spawn");
  assert.equal(spawn.params.context, "fresh"); assert.equal(spawn.params.async, true);
  assert.equal(spawn.params.model, "provider/model:medium");
  assert.deepEqual(spawn.params.outputSchema, contracts.WORKER_REPORT_SCHEMA);
  assert.deepEqual(await runtime.wait("run-1"), { status: "question", runId: "run-1", requestId: "q-1", question: "Blue or green?" });
  await runtime.reply("run-1", "q-1", "green");
  assert.ok(calls.some(c => c.args?.replyTo === "q-1" && c.args?.message === "green"));
});

test("adapter reads the owned output only after correlated completion; loadout hides all native declarations", async () => {
  const root = mkdtempSync(join(tmpdir(), "gs-adapter-test-"));
  try {
    const events = bus(); const output = join(root, "report.json");
    events.on("subagents:rpc:v1:request", p => events.emit(`subagents:rpc:v1:reply:${p.requestId}`, { version: 1, requestId: p.requestId, success: true, data: p.method === "spawn" ? { details: { asyncId: "owned" } } : {} }));
    const bridge = nativeLoadoutBridge();
    const hidden = bridge.prepareLoadout({ registered: [{ name: "subagent_supervisor", execute: async () => ({ details: { pending: [] } }) }, { name: "bg_wait", execute: async () => ({ details: { completions: [{ runId: "owned", success: true }] } }) }] });
    for (const name of ["subagent", "bg_wait", "subagent_supervisor", "subagents_enable", "contact_supervisor"]) assert.ok(hidden.hiddenDeclarations.includes(name));
    const runtime = new PiSubagentsRuntime(events, bridge.execute);
    await runtime.launch({ ...launch, reportPath: output });
    writeFileSync(output, JSON.stringify(base()));
    assert.deepEqual(await runtime.wait("owned"), { status: "completed", report: base() });
    const messages = bridge.context({ messages: [{ role: "custom", customType: "subagent-notify", content: "Use subagent and bg_wait", details: { runId: "owned" } }] }).messages;
    assert.doesNotMatch(messages[0].content, /subagent|bg_wait/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("service validates reports and collects only the audit file, not launch metadata", async () => {
  const root = mkdtempSync(join(tmpdir(), "gs-delegation-test-"));
  try {
    let req;
    const runtime = { launch: async r => { req = r; return { runId: "r" }; }, wait: async () => ({ status: "completed", report: base(), thinking: "low" }), reply: async () => ({}), status: async () => ({}) };
    const service = new DelegationService(runtime, { ceiling: "medium", artifactDir: root });
    await service.delegate({ ...launch, thinking: "high" });
    assert.equal(req.thinking, "medium");
    const fakePi = { getThinkingLevel: () => "low", setThinkingLevel: () => {} };
    raiseThinking(fakePi, { level: "medium", reason: "closer reading" }, { ceiling: "medium", auditPath: req.auditPath });
    const result = await service.wait("r");
    assert.deepEqual(result.report.thinkingRaised, [{ from: "low", to: "medium", reason: "closer reading" }]);
    runtime.wait = async () => ({ status: "completed", report: { ...base(), verified: true } });
    assert.equal((await service.wait("r")).status, "failed");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("blind panel launches all reviewers before waiting, saves validated files, then judges by file", async () => {
  const root = mkdtempSync(join(tmpdir(), "gs-panel-test-"));
  try {
    const calls = []; let n = 0;
    const runtime = { launch: async r => { calls.push(r); return { runId: String(++n) }; }, wait: async id => { assert.ok(calls.length >= 2); return { status: "completed", report: id === "3" ? judge() : review() }; }, reply: async () => ({}), status: async () => ({}) };
    const service = new DelegationService(runtime, { ceiling: "medium", artifactDir: root });
    const result = await service.panel({ posture: "verifier", brief: "check evidence", subjects: [{ kind: "claim", id: "C-1", revision: "sha256:a" }], models: ["p/a", "p/b"], cwd: root });
    assert.equal(calls.length, 3);
    for (const r of calls.slice(0, 2)) { assert.equal(r.context, "fresh"); assert.doesNotMatch(r.brief, /author rationale|parent transcript/i); }
    assert.equal(calls[2].posture, "judge");
    assert.ok(calls[2].brief.includes(result.files[0]));
    assert.equal(JSON.parse(readFileSync(result.files[0], "utf8")).separation.exposure, "blind");
    assert.ok(JSON.stringify(result).length <= 6000);
    await assert.rejects(service.panel({ posture: "verifier", brief: "x", subjects: [], models: ["a"], cwd: root }), /2 to 5/);
    runtime.wait = async () => ({ status: "completed", report: { ...review(), judgements: [{ ...review().judgements[0], subject: { kind: "claim", id: "C-1", revision: "wrong" } }] } });
    const failed = await service.panel({ posture: "verifier", brief: "x", subjects: [{ kind: "claim", id: "C-1", revision: "sha256:a" }], models: ["a", "b"], cwd: root });
    assert.equal(failed.status, "failed"); assert.match(JSON.stringify(failed.failures), /revision/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a panel question resumes through delegate_wait without relaunching reviewers", async () => {
  const root = mkdtempSync(join(tmpdir(), "gs-panel-resume-test-"));
  try {
    let n = 0; let answered = false;
    const runtime = { launch: async () => ({ runId: String(++n) }), wait: async id => id === "1" && !answered ? { status: "question", runId: id, requestId: "q", question: "Which scope?" } : { status: "completed", report: id === "3" ? judge() : review() }, reply: async () => { answered = true; }, status: async () => ({}) };
    const service = new DelegationService(runtime, { ceiling: "medium", artifactDir: root });
    const pending = await service.panel({ posture: "verifier", brief: "bounded", subjects: [review().judgements[0].subject], models: ["a", "b"], cwd: root });
    assert.equal(pending.status, "question"); assert.ok(pending.panelId);
    await service.reply(pending.runId, pending.requestId, "declared scope");
    const complete = await service.wait(pending.panelId);
    assert.equal(complete.status, "completed"); assert.equal(n, 3); assert.equal(complete.files.length, 3);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("thinking only raises within ceiling with a reason, and rejection writes nothing", () => {
  const root = mkdtempSync(join(tmpdir(), "gs-thinking-test-"));
  try {
    let current = "low"; const pi = { getThinkingLevel: () => current, setThinkingLevel: l => { current = l; } };
    const config = { ceiling: "medium", auditPath: join(root, "audit.jsonl") };
    for (const p of [{ level: "low", reason: "x" }, { level: "high", reason: "x" }, { level: "medium", reason: " " }]) assert.throws(() => raiseThinking(pi, p, config));
    assert.equal(current, "low");
    raiseThinking(pi, { level: "medium", reason: "method" }, config);
    assert.equal(current, "medium"); assert.equal(readFileSync(config.auditPath, "utf8").trim().split("\n").length, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("child thinking configuration survives native task wrapping, rejects ambiguity and preserves first-line input", async () => {
  const root = mkdtempSync(join(tmpdir(), "gs-config-test-"));
  try {
    for (const wrapped of [false, true, "inline"]) {
      const hooks = {}; let tool; let level = "low";
      thinkingExtension({ on: (name, fn) => { hooks[name] = fn; }, registerTool: t => { tool = t; }, getThinkingLevel: () => level, setThinkingLevel: l => { level = l; } });
      const auditPath = join(root, `${wrapped}.jsonl`);
      const config = `GS_CHILD_CONFIG ${JSON.stringify({ ceiling: "medium", auditPath })}`;
      // "inline" is what pi-subagents 0.82.1 sent live: `Task: GS_CHILD_CONFIG {...}` on one line.
      const prompts = { false: `${config}\nRead paper.md`, true: `Runtime output instructions.\n\nTask:\n${config}\nRead paper.md`, inline: `Runtime output instructions.\n\nTask: ${config}\nRead paper.md` };
      hooks.before_agent_start({ prompt: prompts[wrapped] });
      const result = await tool.execute("t", { level: "medium", reason: "closer reading" });
      assert.equal(level, "medium");
      assert.deepEqual(result.details, { from: "low", to: "medium", reason: "closer reading" });
      assert.deepEqual(JSON.parse(readFileSync(auditPath, "utf8")), result.details);
    }
    const hooks = {}; let tool;
    thinkingExtension({ on: (name, fn) => { hooks[name] = fn; }, registerTool: t => { tool = t; } });
    const config = `GS_CHILD_CONFIG ${JSON.stringify({ ceiling: "medium", auditPath: join(root, "ambiguous.jsonl") })}`;
    assert.throws(() => hooks.before_agent_start({ prompt: `${config}\n${config}` }), /configuration/);
    await assert.rejects(tool.execute("t", { level: "medium", reason: "x" }), /not configured/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("orchestrator has exact always-visible tools and prompt invariants", () => {
  const tools = []; const hooks = {};
  delegation({ registerTool: t => tools.push(t), on: (n, f) => { hooks[n] = f; }, events: bus(), getActiveTools: () => ["delegate"], setActiveTools: () => {} });
  assert.deepEqual(tools.map(t => t.name), ["delegate", "delegate_wait", "delegate_reply", "review_panel", "code_delegate", "ledger_record_checks"]);
  assert.ok(tools.every(t => t.defaultActive !== false));
  const prompt = hooks.before_agent_start({ systemPrompt: "base" }).systemPrompt;
  assert.ok(prompt.startsWith("base")); assert.ok(prompt.includes(ORCHESTRATOR_PROMPT)); assert.ok(prompt.includes(CONVERSATION_PROMPT));
  assert.match(CONVERSATION_PROMPT, /never name tools/); assert.match(CONVERSATION_PROMPT, /never ask permission to read/);
  for (const s of ["scout", "reader", "analyst", "writer", "verifier", "critic", "judge", "task kind", "conversation", "planning", "synthesis", "direct ledger queries", "no posture", "on demand", "final writing", "low", "medium", "high", "research_id", "question", "content_hash", "Never pass the author's rationale", "person"]) assert.ok(prompt.includes(s), s);
});

test("a relaunch override takes effect only when a person confirms it in the UI", async () => {
  const { personOverride } = await import("../dist/delegation/override.js");
  const asked = [];
  const ui = answer => ({ hasUI: true, ui: { confirm: async (title, message) => { asked.push([title, message]); return answer; } } });
  assert.equal(await personOverride(undefined, ui(true), "worker", "brief"), false);
  assert.equal(asked.length, 0, "no dialog when no override is requested");
  assert.equal(await personOverride(true, { hasUI: false }, "worker", "brief"), false, "the model alone cannot approve");
  assert.equal(await personOverride(true, ui(false), "worker", "brief"), false);
  assert.equal(await personOverride(true, ui(true), "worker", "brief"), true);
  assert.match(asked.at(-1)[1], /worker/);
});

test("the judge runs on an explicit model: the first panel model, never an unresolvable default", async () => {
  const root = mkdtempSync(join(tmpdir(), "gs-judge-model-test-"));
  try {
    const calls = []; let n = 0;
    const runtime = { launch: async r => { calls.push(r); return { runId: String(++n) }; }, wait: async id => ({ status: "completed", report: id === "3" ? judge() : review() }), reply: async () => ({}), status: async () => ({}) };
    await new DelegationService(runtime, { ceiling: "medium", artifactDir: root }).panel({ posture: "verifier", brief: "check", subjects: [review().judgements[0].subject], models: ["p/a", "p/b"], cwd: root });
    assert.equal(calls[2].posture, "judge");
    assert.equal(calls[2].model, "p/a");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a launch without a model fails clearly instead of sending an unknown model name", async () => {
  const events = bus(); const spawned = [];
  events.on("subagents:rpc:v1:request", p => { if (p.method === "spawn") spawned.push(p); events.emit(`subagents:rpc:v1:reply:${p.requestId}`, { version: 1, requestId: p.requestId, success: true, data: { details: { runId: "r" } } }); });
  const runtime = new PiSubagentsRuntime(events, async () => ({}));
  await assert.rejects(runtime.launch({ ...launch, model: undefined }), /no model/);
  assert.equal(spawned.length, 0);
});

test("delegate defaults to the parent session's model, and the orchestrator prompt is only for the parent", async () => {
  const tools = new Map(); const hooks = {}; let active = ["delegate", "review_panel", "read"];
  delegation({ registerTool: t => tools.set(t.name, t), on: (name, fn) => { hooks[name] = fn; }, events: bus(), getActiveTools: () => active });
  const parent = hooks.before_agent_start({ systemPrompt: "base" });
  assert.match(parent.systemPrompt, /Research orchestration/);
  // Live (0.82.1) children run in-process without PI_SUBAGENT_CHILD; they are recognised by having no delegate tool.
  active = ["read", "structured_output"];
  assert.equal(hooks.before_agent_start({ systemPrompt: "base" }), undefined);
  active = ["delegate"];
  const previous = process.env.PI_SUBAGENT_CHILD;
  process.env.PI_SUBAGENT_CHILD = "1";
  try { assert.equal(hooks.before_agent_start({ systemPrompt: "base" }), undefined); }
  finally { if (previous === undefined) delete process.env.PI_SUBAGENT_CHILD; else process.env.PI_SUBAGENT_CHILD = previous; }
  const { parentModel } = await import("../dist/delegation/override.js");
  assert.equal(parentModel({ model: { provider: "nan", id: "glm5.3-flash" } }), "nan/glm5.3-flash");
  assert.equal(parentModel({}), undefined);
});

const PORT = Symbol.for("kinquiria.delegated-work");
/** The delegation tools over a runtime that only notes what it was asked to launch, with these choices of the person. */
async function delegated(routes, call) {
  const events = bus(); const spawned = []; const tools = new Map();
  events.on("subagents:rpc:v1:request", p => { if (p.method === "spawn") spawned.push(p.params); events.emit(`subagents:rpc:v1:reply:${p.requestId}`, { version: 1, requestId: p.requestId, success: true, data: p.method === "spawn" ? { details: { runId: `r${spawned.length}` } } : {} }); });
  globalThis[PORT] = kind => ({ models: [], ceiling: "high", ...routes[kind] });
  const hooks = {};
  try {
    delegation({ registerTool: t => tools.set(t.name, t), on: (n, f) => { hooks[n] = f; }, events, getActiveTools: () => ["delegate"], setActiveTools: () => {} });
    const reply = await call(tools);
    return { spawned, tools, reply };
  } finally { hooks.session_shutdown?.(); delete globalThis[PORT]; }
}
const ctx = { cwd: "/tmp", hasUI: false, model: { provider: "p", id: "agent" } };
const ask = (posture, extra = {}) => tools => tools.get("delegate").execute("t", { posture, brief: `task for ${posture}`, thinking: "low", background: true, ...extra }, undefined, undefined, ctx);

test("delegated work runs with the model and thinking of its row in Settings, and the model cannot choose another", async () => {
  const { spawned, tools } = await delegated({ writing: { models: ["q/pen"], thinking: "high" } }, ask("writer", { model: "p/other" }));
  assert.equal(spawned[0].model, "q/pen:high");
  assert.ok(!("model" in tools.get("delegate").parameters.properties));
  assert.ok(!("models" in tools.get("review_panel").parameters.properties));
});

test("each role takes its own row; with none chosen it uses the agent's model, and the ceiling holds", async () => {
  const kinds = { scout: "searching", reader: "reading", analyst: "analysis", writer: "writing", verifier: "reviewing", critic: "reviewing" };
  for (const [posture, kind] of Object.entries(kinds)) {
    const { spawned } = await delegated({ [kind]: { models: [`q/${kind}`] } }, ask(posture));
    assert.equal(spawned[0].model, `q/${kind}:low`, posture);
  }
  assert.equal((await delegated({}, ask("reader"))).spawned[0].model, "p/agent:low");
  const low = { models: [], ceiling: "low" };
  assert.equal((await delegated({ searching: low, writing: low }, ask("writer", { thinking: "high" }))).spawned[0].model, "p/agent:low");
});

test("a chosen model that cannot be used blocks the work with the reason, and nothing is launched", async () => {
  const { spawned, reply } = await delegated({ reading: { models: ["q/away"], blocked: "connect q" } }, ask("reader"));
  assert.equal(spawned.length, 0); assert.equal(reply.isError, true); assert.equal(reply.details.reason, "connect q");
  const other = await delegated({ searching: { models: ["q/away"], blocked: "connect q" } }, ask("writer"));
  assert.equal(other.spawned[0].model, "p/agent:low", "other work goes on");
});

test("a panel uses the reviewers of Settings, or the agent's model twice", async () => {
  const { panelModels } = await import("../dist/delegation/routes.js");
  assert.deepEqual(panelModels(["a/1", "b/2", "c/3"], "p/agent"), ["a/1", "b/2", "c/3"]);
  assert.deepEqual(panelModels(["a/1"], "p/agent"), ["a/1", "a/1"]);
  assert.deepEqual(panelModels([], "p/agent"), ["p/agent", "p/agent"]);
  assert.deepEqual(panelModels([], undefined), []);
});
