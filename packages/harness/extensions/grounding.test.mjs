import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { codeDelegate } from "../dist/delegation/code.js";
import { CODE_MODE_PROMPT, GROUNDING_BRIEF } from "../dist/delegation/grounding.js";
import { syncProject } from "../dist/index.js";
import delegation from "./delegation.js";
import grounding from "./grounding.js";

const PACK = ["workspace_search", "workspace_read", "library_retrieve", "ledger_lineage", "ledger_findings", "discovery_search", "propose_change", "memory_search", "memory_get", "memory_save"];

function host() {
  const tools = new Map(); const hooks = {};
  return { pi: { registerTool: (t) => tools.set(t.name, t), on: (n, f) => { hooks[n] = f; }, events: { on: () => () => {}, emit: () => {} }, getActiveTools: () => ["delegate"] }, tools, hooks };
}
function withEnv(values, fn) {
  const saved = Object.fromEntries(Object.keys(values).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(values)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  const restore = () => { for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  try { const out = fn(); return out instanceof Promise ? out.finally(restore) : (restore(), out); } catch (e) { restore(); throw e; }
}

test("the grounding brief makes the code process take methods from the sources and never fill gaps from memory", () => {
  assert.match(GROUNDING_BRIEF, /equations, parameters, constants and methods/);
  assert.match(GROUNDING_BRIEF, /source and its locator/);
  assert.match(GROUNDING_BRIEF, /not found in the project's sources/);
  assert.match(GROUNDING_BRIEF, /propose_change/);
  assert.match(GROUNDING_BRIEF, /pass the question as asked in query and its formulations in the languages the library holds in queries/);
  assert.match(GROUNDING_BRIEF, /weak: true is a lead to read the source and check, not support/);
  assert.match(GROUNDING_BRIEF, /no_evidence or degraded means go to the next tier/);
  assert.match(GROUNDING_BRIEF, /memory_search.*library_retrieve.*discovery_search \(online, only when those have nothing\)/);
  assert.match(GROUNDING_BRIEF, /library_retrieve and library_search_across: They match words/);
});

test("with a project.yaml, gentle-pi gets the project's brief and the project's memory (ADR-0024, ADR-0025)", async () => {
  const root = mkdtempSync(join(tmpdir(), "gs-grounding-"));
  try {
    const research = join(root, "research"); const repo = join(root, "code"); mkdirSync(research); mkdirSync(repo);
    const descriptor = syncProject({ workspace: research, title: "Fatigue" });
    const calls = [];
    const deps = { git: async (cwd, args) => args.includes("--show-toplevel") ? cwd : args.includes("--is-inside-work-tree") ? "true" : "", run: async (command, args, options) => { calls.push({ args, options }); return { exitCode: 0, timedOut: false }; } };
    await codeDelegate({ researchDir: research, repo, brief: "implement eq. 3", gentlePi: "/installed/gentle-pi" }, deps);
    const { args, options } = calls[0];
    const appended = args[args.indexOf("--append-system-prompt") + 1];
    assert.ok(appended.startsWith(GROUNDING_BRIEF));
    assert.match(appended, /Project: Fatigue/);
    assert.equal(options.env.ENGRAM_PROJECT, `gs-${descriptor.project.id}`);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("code_delegate loads the grounding pack into gentle-pi, bound to the research workspace, with the brief appended", async () => {
  const root = mkdtempSync(join(tmpdir(), "gs-grounding-"));
  try {
    const research = join(root, "research"); const repo = join(root, "code"); mkdirSync(research); mkdirSync(repo);
    const calls = [];
    const deps = { git: async (cwd, args) => args.includes("--show-toplevel") ? cwd : args.includes("--is-inside-work-tree") ? "true" : "", run: async (command, args, options) => { calls.push({ args, options }); return { exitCode: 0, timedOut: false }; } };
    await codeDelegate({ researchDir: research, repo, brief: "implement eq. 3", gentlePi: "/installed/gentle-pi", grounding: { ledgerRoot: "ledger", libraryRoot: "library" } }, deps);
    const { args, options } = calls[0];
    assert.ok(args.some((a) => a.endsWith("/extensions/grounding.js")), "grounding extension loaded");
    assert.equal(args[args.indexOf("--append-system-prompt") + 1], GROUNDING_BRIEF);
    assert.equal(options.env.GS_GROUNDING_WORKSPACE, research);
    assert.equal(options.env.GS_GROUNDING_LEDGER, "ledger");
    assert.equal(options.env.GS_GROUNDING_LIBRARY, "library");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("the grounding pack is exactly the read-only tools plus propose_change and the project memory, bound to the research workspace", async () => {
  const research = mkdtempSync(join(tmpdir(), "gs-grounding-ws-"));
  try {
    mkdirSync(layoutPath(research, "notes"), { recursive: true });
    writeFileSync(layoutPath(research, "notes", "method.md"), "# Paris law\nda/dN = C (dK)^m with m = 3.\n");
    await withEnv({ GS_GROUNDING_WORKSPACE: research, GS_GROUNDING_PROPOSALS: "proposals" }, async () => {
      const { pi, tools } = host();
      grounding(pi);
      assert.deepEqual([...tools.keys()].sort(), [...PACK].sort());
      for (const name of PACK.filter((n) => n !== "propose_change" && n !== "memory_save")) assert.equal(tools.get(name).annotations.readOnlyHint, true, name);
      assert.equal(tools.get("library_retrieve").parameters.properties.queries.type, "array");
      assert.deepEqual(tools.get("library_retrieve").parameters.required, ["query"]);
      assert.match(tools.get("library_retrieve").description, /queries.*weak: true is a lead.*no_evidence/s);
      for (const tool of tools.values()) assert.equal(tool.parameters.properties.workspace, undefined, `${tool.name} takes no workspace: it is bound`);
      const hits = await tools.get("workspace_search").execute("c", { query: "Paris law" });
      assert.equal(hits.details.hits[0].id, "note:method");
      const proposed = await tools.get("propose_change").execute("c", { target: layoutRelative("notes", "code-findings.md"), change: { type: "create", content: "m was 3.2 in the code" } });
      assert.equal(proposed.details.status, "pending");
      assert.throws(() => readFileSync(layoutPath(research, "notes", "code-findings.md")), "a finding is a proposal, never a written note");
    });
  } finally { rmSync(research, { recursive: true, force: true }); }
});

test("without a bound research workspace the grounding pack registers nothing", () => {
  withEnv({ GS_GROUNDING_WORKSPACE: undefined }, () => {
    const { pi, tools } = host();
    grounding(pi);
    assert.equal(tools.size, 0);
  });
});

test("a code session gives the orchestrator the code-mode prompt: it never writes code itself", () => {
  assert.match(CODE_MODE_PROMPT, /never write code/i);
  assert.match(CODE_MODE_PROMPT, /code_delegate/);
  withEnv({ GS_SESSION_KIND: "code" }, () => {
    const { pi, hooks } = host();
    delegation(pi);
    assert.match(hooks.before_agent_start({ systemPrompt: "base" }).systemPrompt, /never write code/i);
  });
  withEnv({ GS_SESSION_KIND: undefined }, () => {
    const { pi, hooks } = host();
    delegation(pi);
    assert.doesNotMatch(hooks.before_agent_start({ systemPrompt: "base" }).systemPrompt, /Code session/);
  });
});
