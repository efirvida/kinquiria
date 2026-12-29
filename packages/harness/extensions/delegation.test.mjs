import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import { DelegationService } from "../dist/delegation/service.js";
import { raiseThinking } from "../dist/delegation/thinking.js";
import { helperDefinition, refusal } from "../dist/delegation/helpers.js";
import { CONVERSATION_PROMPT, ORCHESTRATOR_PROMPT } from "../dist/delegation/prompt.js";
import delegation from "./delegation.js";
import { createDiscoverExtension } from "./discover.js";
import { createLibrary, LibraryCatalog } from "@kinquiria/library";

// Model the peer's complete child allowlist, not the parent's registered/default-active tools.
async function scoutHost(services) {
  const { tools: names, extensions } = helperDefinition("scout");
  const refuse = refusal(names, tmpdir());
  const tools = new Map(); const hooks = new Map(); let active = [];
  const pi = {
    registerTool: tool => tools.set(tool.name, tool),
    on: (event, fn) => { const list = hooks.get(event) ?? []; list.push(fn); hooks.set(event, list); },
    getAllTools: () => [...tools.values()], getActiveTools: () => active,
    setActiveTools: names => { active = names.filter(name => tools.has(name)); },
  };
  for (const path of extensions) {
    const extension = basename(path) === "discover.js" && services ? createDiscoverExtension(services) : (await import(pathToFileURL(path).href)).default;
    extension(pi);
  }
  pi.setActiveTools(names);
  const invoke = async (name, args, ctx) => {
    const reason = refuse(name, args);
    if (reason) throw Error(reason);
    assert.ok(active.includes(name), `${name} is executable in this child`);
    return (await tools.get(name).execute("child-call", args, undefined, undefined, ctx)).details;
  };
  return { pi, tools, hooks, names, invoke };
}

const scoutReads = [
  "capability_search", "capability_describe", "discover_run", "discover_get", "discover_screen", "discover_status", "discovery_search",
  "library_list_libraries", "library_search_across", "library_reference_tree", "library_keyword_groups", "library_author_proposals",
  "library_keyword_candidates", "library_bibliometrics", "library_network", "library_network_export", "library_retrieve", "library_read", "library_candidates", "library_plan_acquisition",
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
    await assert.rejects(host.invoke(name, { workspace, libraryRoot: "lib", keys: run.works.map(w => w.key) }), /not part of this task/);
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

test("blind panel launches all reviewers before waiting, saves validated files, then judges what they say", async () => {
  const root = mkdtempSync(join(tmpdir(), "gs-panel-test-"));
  try {
    const calls = []; let n = 0;
    const runtime = { launch: async r => { calls.push(r); return { runId: String(++n) }; }, wait: async id => { assert.ok(calls.length >= 2); return { status: "completed", report: id === "3" ? judge() : review() }; }, reply: async () => ({}) };
    const service = new DelegationService(runtime, { ceiling: "medium", artifactDir: root });
    const result = await service.panel({ brief: "check evidence", subjects: [{ kind: "claim", id: "C-1", revision: "sha256:a" }], models: ["p/a", "p/b"], cwd: root });
    assert.equal(calls.length, 3);
    for (const r of calls.slice(0, 2)) { assert.equal(r.context, "fresh"); assert.doesNotMatch(r.brief, /author rationale|parent transcript/i); }
    assert.equal(calls[2].posture, "judge");
    assert.ok(calls[2].contract, "the judge has no tools"); assert.match(calls[2].brief, /## R1, as data[\s\S]*## R2, as data/); assert.ok(calls[2].brief.includes('"reason": "quote"'));
    assert.equal(JSON.parse(readFileSync(result.files[0], "utf8")).separation.exposure, "blind");
    assert.ok(JSON.stringify(result).length <= 6000);
    await assert.rejects(service.panel({ brief: "x", subjects: [], models: ["a"], cwd: root }), /2 to 5/);
    runtime.wait = async () => ({ status: "completed", report: { ...review(), judgements: [{ ...review().judgements[0], subject: { kind: "claim", id: "C-1", revision: "wrong" } }] } });
    const failed = await service.panel({ brief: "x", subjects: [{ kind: "claim", id: "C-1", revision: "sha256:a" }], models: ["a", "b"], cwd: root });
    assert.equal(failed.status, "failed"); assert.match(JSON.stringify(failed.failures), /revision/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a panel question resumes through delegate_wait without relaunching reviewers", async () => {
  const root = mkdtempSync(join(tmpdir(), "gs-panel-resume-test-"));
  try {
    let n = 0; let answered = false;
    const runtime = { launch: async () => ({ runId: String(++n) }), wait: async id => id === "1" && !answered ? { status: "question", runId: id, requestId: "q", question: "Which scope?" } : { status: "completed", report: id === "3" ? judge() : review() }, reply: async () => { answered = true; } };
    const service = new DelegationService(runtime, { ceiling: "medium", artifactDir: root });
    const pending = await service.panel({ brief: "bounded", subjects: [review().judgements[0].subject], models: ["a", "b"], cwd: root });
    assert.equal(pending.status, "question"); assert.ok(pending.panelId);
    await service.reply(pending.runId, pending.requestId, "declared scope");
    const complete = await service.wait(pending.panelId);
    assert.equal(complete.status, "completed"); assert.equal(n, 3); assert.equal(complete.files.length, 3);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

/** The sections that the extension gives to the instructions. It never answers with the whole text: that loses the provider's cache. */
const instructions = (hooks) => {
  const sections = {};
  assert.equal(hooks.before_agent_start({ systemPromptOptions: { sections } }), undefined);
  return sections;
};

test("orchestrator has exact always-visible tools and prompt invariants", () => {
  const tools = []; const hooks = {};
  delegation({ registerTool: t => tools.push(t), on: (n, f) => { hooks[n] = f; }, events: bus(), getActiveTools: () => ["delegate"], setActiveTools: () => {} });
  assert.deepEqual(tools.map(t => t.name), ["delegate", "delegate_wait", "delegate_reply", "review_panel", "ledger_record_checks"]);
  assert.ok(tools.every(t => t.defaultActive !== false));
  const prompt = instructions(hooks).work;
  assert.ok(prompt.includes(ORCHESTRATOR_PROMPT.trim())); assert.ok(prompt.includes(CONVERSATION_PROMPT.trim()));
  assert.match(CONVERSATION_PROMPT, /never name tools/); assert.match(CONVERSATION_PROMPT, /never ask permission to read/);
  for (const s of ["scout", "reader", "analyst", "writer", "reviewer", "judge", "calculation-and-code", "other-explanations", "clarity", "kind of the task", "difficulty", "light", "usual", "hard", "conversation", "planning", "synthesis", "direct ledger queries", "no posture", "on demand", "final writing", "research_id", "question", "content_hash", "Never pass the author's rationale", "person"]) assert.ok(prompt.includes(s), s);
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
    const runtime = { launch: async r => { calls.push(r); return { runId: String(++n) }; }, wait: async id => ({ status: "completed", report: id === "3" ? judge() : review() }), reply: async () => ({}) };
    await new DelegationService(runtime, { ceiling: "medium", artifactDir: root }).panel({ brief: "check", subjects: [review().judgements[0].subject], models: ["p/a", "p/b"], cwd: root });
    assert.equal(calls[2].posture, "judge");
    assert.equal(calls[2].model, "p/a");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

const shown = r => `${r.model}:${r.thinking}`;
const PORT = Symbol.for("kinquiria.delegated-work");
/** The delegation tools over a host that only notes what it was asked to open, with these choices of the person. */
async function delegated(routes, call) {
  const spawned = []; const told = []; const tools = new Map();
  const host = { onStop() {}, announce: e => told.push(e), open: async r => { spawned.push(r); return { prompt: async () => ({ text: "{}" }), thinking: () => r.thinking, setThinking() {}, abort: async () => {}, dispose: async () => {} }; } };
  const events = { on: () => () => {}, emit: (name, offer) => { if (name === "kinquiria:helpers") offer(host); } };
  globalThis[PORT] = kind => ({ models: [], ceiling: "high", ...routes[kind] });
  const hooks = {};
  try {
    delegation({ registerTool: t => tools.set(t.name, t), on: (n, f) => { hooks[n] = f; }, events, getActiveTools: () => ["delegate"], setActiveTools: () => {} });
    const reply = await call(tools);
    await new Promise(resolve => setImmediate(resolve));
    return { spawned, tools, reply, told };
  } finally { hooks.session_shutdown?.(); delete globalThis[PORT]; }
}
const ctx = { cwd: "/tmp", hasUI: false, modelRegistry: {}, sessionManager: { getSessionId: () => "s" }, model: { provider: "p", id: "agent" } };
const ask = (posture, extra = {}) => tools => tools.get("delegate").execute("t", { posture, brief: `task for ${posture}`, difficulty: "light", background: true, ...extra }, undefined, undefined, ctx);

test("delegated work runs with the model and thinking of its row in Settings, and no model outside it can be named", async () => {
  const writing = { models: ["q/pen"], thinking: "high" };
  const { spawned, tools } = await delegated({ writing }, ask("writer"));
  assert.equal(shown(spawned[0]), "q/pen:high");
  const other = await delegated({ writing }, ask("writer", { model: "p/other" }));
  assert.equal(other.spawned.length, 0); assert.match(other.reply.details.reason, /does not let p\/other do this work. Allowed: q\/pen/);
  assert.match((await delegated({}, ask("writer", { model: "p/other" }))).reply.details.reason, /chose no models/);
  assert.ok(!("models" in tools.get("review_panel").parameters.properties));
});

test("each role takes its own row; with none chosen it uses the agent's model, and the ceiling holds", async () => {
  const kinds = { scout: "searching", reader: "reading", analyst: "analysis", writer: "writing", reviewer: "reviewing" };
  for (const [posture, kind] of Object.entries(kinds)) {
    const { spawned } = await delegated({ [kind]: { models: [`q/${kind}`] } }, ask(posture));
    assert.equal(shown(spawned[0]), `q/${kind}:low`, posture);
  }
  assert.equal(shown((await delegated({}, ask("reader"))).spawned[0]), "p/agent:low");
  const low = { models: [], ceiling: "low" };
  assert.equal(shown((await delegated({ searching: low, writing: low }, ask("writer", { difficulty: "hard" }))).spawned[0]), "p/agent:low");
});

test("of several allowed models the agent names one, or the difficulty takes it by its price", async () => {
  const { allowedModels, byDifficulty } = await import("../dist/delegation/routes.js");
  const prices = { big: 30, small: 6, middle: 18 };
  // The person has them by subscription, at zero; the price is that of who sells them.
  const modelRegistry = { getAll: () => Object.entries(prices).flatMap(([id, price]) => [{ provider: "r", id, cost: { input: 0, output: 0 } }, { provider: "shop", id, cost: { input: price / 6, output: price * 5 / 6 } }]) };
  const analysis = { models: ["q/big", "r/own", "q/small"] };
  const run = async extra => shown((await delegated({ analysis }, tools => tools.get("delegate").execute("t", { posture: "analyst", brief: "x", background: true, ...extra }, undefined, undefined, { ...ctx, modelRegistry }))).spawned[0]);
  assert.equal(await run({ difficulty: "light" }), "r/own:low", "one with no price counts as the smallest");
  assert.equal(await run({ difficulty: "usual" }), "q/small:medium");
  assert.equal(await run({ difficulty: "hard" }), "q/big:high");
  assert.equal(await run({ difficulty: "hard", model: "q/small" }), "q/small:high");
  assert.equal(byDifficulty(["small", "big"], "usual", m => prices[m]), "big", "in doubt, the abler of two");
  assert.equal(byDifficulty([], "hard", () => 1), undefined);
  globalThis[PORT] = kind => ({ models: kind === "analysis" ? analysis.models : ["q/one"], ceiling: "high" });
  try {
    const said = allowedModels(m => prices[m.slice(2)]);
    assert.match(said, /- analyst: q\/big \(\$30 a million tokens in and out\); r\/own; q\/small/);
    assert.doesNotMatch(said, /q\/one/);
  } finally { delete globalThis[PORT]; }
  assert.equal(allowedModels(() => 1), "");
});

test("the difficulty of a task says how much its helper thinks, and a harder one can follow a lighter that fell short", async () => {
  const levels = [];
  for (const difficulty of ["light", "usual", "hard"]) levels.push(shown((await delegated({}, ask("reader", { difficulty }))).spawned[0]));
  assert.deepEqual(levels, ["p/agent:low", "p/agent:medium", "p/agent:high"]);
  const cap = async (posture, thinking) => {
    let asked;
    await new DelegationService({ launch: async r => { asked = r; return { runId: "r" }; }, wait: async () => ({}), reply: async () => ({}) }, { ceiling: "high", tokenCap: 10 }).delegate({ ...launch, posture, thinking });
    return asked.tokenCap;
  };
  assert.deepEqual([await cap("analyst", "medium"), await cap("analyst", "high"), await cap("reader", "low")], [10, 30, 30]);
  const again = async (...asked) => {
    const service = new DelegationService({ launch: async () => ({ runId: "r" }), wait: async () => ({}), reply: async () => ({}) }, { ceiling: "high" });
    for (const [model, thinking] of asked) await service.delegate({ ...launch, model, thinking });
  };
  await again(["p/small", "low"], ["p/big", "high"]);
  await again(["p/small", "medium"], ["p/big", "medium"]);
  await assert.rejects(again(["p/m", "low"], ["p/m", "low"]), /already ran/);
  await assert.rejects(again(["p/big", "high"], ["p/small", "low"]), /already ran/);
});

test("a chosen model that cannot be used blocks the work with the reason, and nothing is launched", async () => {
  const { spawned, reply, told } = await delegated({ reading: { models: ["q/away"], blocked: "connect q" } }, ask("reader"));
  assert.equal(spawned.length, 0); assert.equal(reply.isError, true); assert.equal(reply.details.reason, "connect q");
  assert.deepEqual(told.map(e => [e.type, e.work ?? e.reason]), [["subagent_start", "reading"], ["subagent_end", "connect q"]], "the trace shows what could not start");
  const other = await delegated({ searching: { models: ["q/away"], blocked: "connect q" } }, ask("writer"));
  assert.equal(shown(other.spawned[0]), "p/agent:low", "other work goes on");
});

test("a panel uses the reviewers of Settings, or the agent's model twice", async () => {
  const { panelModels } = await import("../dist/delegation/routes.js");
  assert.deepEqual(panelModels(["a/1", "b/2", "c/3"], "p/agent"), ["a/1", "b/2", "c/3"]);
  assert.deepEqual(panelModels(["a/1"], "p/agent"), ["a/1", "a/1"]);
  assert.deepEqual(panelModels([], "p/agent"), ["p/agent", "p/agent"]);
  assert.deepEqual(panelModels([], undefined), []);
});

test("a session with another list of tools is not told to hand work over", async () => {
  const hooks = {}; let active = ["delegate", "review_panel", "read"];
  delegation({ registerTool: () => {}, on: (name, fn) => { hooks[name] = fn; }, events: bus(), getActiveTools: () => active });
  assert.match(instructions(hooks).work, /Research orchestration/);
  active = ["read"];
  assert.deepEqual(instructions(hooks), {});
  const { parentModel } = await import("../dist/delegation/override.js");
  assert.equal(parentModel({ model: { provider: "nan", id: "glm5.3-flash" } }), "nan/glm5.3-flash");
  assert.equal(parentModel({}), undefined);
});

test("in Pi alone, handing work over says that it needs the application", async () => {
  const tools = new Map();
  delegation({ registerTool: t => tools.set(t.name, t), on: () => {}, events: bus() });
  const params = { delegate: { posture: "analyst", brief: "x", difficulty: "light", background: true }, delegate_wait: { runId: "r" }, delegate_reply: { runId: "r", requestId: "q", message: "x" }, review_panel: { brief: "x", subjects: [review().judgements[0].subject] } };
  for (const [name, one] of Object.entries(params)) {
    const reply = await tools.get(name).execute("t", one, undefined, undefined, ctx);
    assert.equal(reply.isError, true); assert.match(reply.details.reason, /needs the application/, name);
  }
});

test("what a helper says of its own thinking is dropped: only the runtime's record counts", async () => {
  const root = mkdtempSync(join(tmpdir(), "gs-delegation-test-"));
  try {
    let asked; const change = { from: "low", to: "medium", reason: "closer reading" };
    const runtime = { launch: async r => { asked = r; return { runId: "r" }; }, wait: async () => ({ status: "completed", report: { ...base(), thinkingRaised: [{ from: "low", to: "high", reason: "invented" }] }, thinkingRaised: [change] }), reply: async () => ({}) };
    const service = new DelegationService(runtime, { ceiling: "medium", artifactDir: root });
    await service.delegate({ ...launch, thinking: "high" });
    assert.equal(asked.thinking, "medium");
    assert.deepEqual((await service.wait("r")).report.thinkingRaised, [change]);
    runtime.wait = async () => ({ status: "completed", report: { ...base(), verified: true } });
    assert.equal((await service.wait("r")).status, "failed");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("thinking only raises, within the ceiling and with a reason; a refusal records nothing", () => {
  let current = "low"; const raised = [];
  const session = { thinking: () => current, setThinking: l => { current = l; } };
  const config = { ceiling: "medium", record: change => raised.push(change) };
  for (const p of [{ level: "low", reason: "x" }, { level: "high", reason: "x" }, { level: "medium", reason: " " }]) assert.throws(() => raiseThinking(session, p, config));
  assert.equal(current, "low"); assert.equal(raised.length, 0);
  raiseThinking(session, { level: "medium", reason: "method" }, config);
  assert.equal(current, "medium"); assert.equal(raised.length, 1);
});

test("no definition gives a shell, a file write, the way to hand work over, nor a change of the record", () => {
  for (const posture of ["scout", "reader", "analyst", "writer", "reviewer", "judge"]) {
    const { tools, extensions } = helperDefinition(posture);
    for (const name of ["bash", "write", "edit", "delegate", "review_panel", "capability_call", "ledger_record_checks", "ledger_promote_draft"]) assert.ok(!tools.includes(name), `${posture}: ${name}`);
    assert.ok(extensions.some(path => path.endsWith("application-folder.js")), posture);
  }
  assert.deepEqual(helperDefinition("judge").tools, []);
  for (const name of ["memory_search", "library_retrieve", "discover_run"]) assert.ok(!helperDefinition("reviewer").tools.includes(name), name);
});
