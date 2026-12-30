import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { recordInboxDocuments } from "@kinquiria/library";
import capabilities from "./capabilities.js";
import projectExtension from "./project.js";

const writeDescriptor = (workspace, text) => {
  mkdirSync(layoutPath(workspace, "applicationFolder"), { recursive: true });
  writeFileSync(layoutPath(workspace, "projectFile"), text);
};

function host() {
  const tools = new Map();
  const hooks = {};
  const all = {};
  let active = new Set();
  const pi = {
    registerTool(tool) { tools.set(tool.name, tool); if (tool.defaultActive !== false) active.add(tool.name); },
    on(name, fn) { hooks[name] ??= fn; (all[name] ??= []).push(fn); },
    getAllTools: () => [...tools.values()].map(({ name, description, parameters }) => ({ name, description, parameters })),
    getActiveTools: () => [...active],
    setActiveTools(names) { active = new Set(names.filter((n) => tools.has(n))); },
  };
  return { pi, tools, hooks, all };
}

const start = () => ({ systemPromptOptions: { sections: {} } });

test("project_describe is read-only, starts inactive and is found under doc", async () => {
  const { pi, tools } = host();
  projectExtension(pi);
  capabilities(pi);
  assert.equal(tools.get("project_describe").defaultActive, false);
  assert.equal(tools.get("project_describe").annotations.readOnlyHint, true);
  const found = await tools.get("capability_search").execute("c", { namespace: "doc" });
  assert.ok(found.details.capabilities.map((c) => c.capability).includes("doc.project_describe"));
});

test("with no project.yaml the tool derives one and says so; the brief reaches the turn", async () => {
  const { pi, tools, hooks, all } = host();
  projectExtension(pi);
  const workspace = mkdtempSync(join(tmpdir(), "project-tool-"));
  const state = join(workspace, "state.json");
  try {
    mkdirSync(layoutPath(workspace, "notes"), { recursive: true });
    const out = await tools.get("project_describe").execute("c", { workspace, section: "locations" });
    assert.equal(out.details.derived, true);
    assert.equal(out.details.project.notes.path, layoutRelative("notes"));
    writeFileSync(state, JSON.stringify({ workspace }));
    process.env.KINQUIRIA_UI_STATE = state;
    const { message } = await all.before_agent_start[1](start());
    assert.match(message.content, /^The research project/);
    assert.match(message.content, /derived from the folder/);
    delete process.env.KINQUIRIA_UI_STATE;
    assert.equal(await hooks.before_agent_start(start()), undefined);
  } finally {
    delete process.env.KINQUIRIA_UI_STATE;
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("a broken project.yaml is said in the brief and does not fail the turn", async () => {
  const { pi, hooks, all } = host();
  projectExtension(pi);
  const workspace = mkdtempSync(join(tmpdir(), "project-bad-"));
  try {
    writeDescriptor(workspace, "schema: kinquiria.project/9\nproject:\n  title: x\n");
    writeFileSync(join(workspace, "state.json"), JSON.stringify({ workspace }));
    process.env.KINQUIRIA_UI_STATE = join(workspace, "state.json");
    const { message } = await all.before_agent_start[1](start());
    assert.match(message.content, /project.yaml could not be read: .*not supported/);
  } finally {
    delete process.env.KINQUIRIA_UI_STATE;
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("the grounding rule is the first thing the turn receives, whole, however crowded the brief", async () => {
  const { GROUNDING_RULE } = await import("../dist/delegation/grounding.js");
  assert.ok(GROUNDING_RULE.length <= 900, `the rule is short (${GROUNDING_RULE.length})`);
  const { pi, all } = host();
  projectExtension(pi);
  const workspace = mkdtempSync(join(tmpdir(), "project-rule-"));
  try {
    const libraries = Array.from({ length: 30 }, (_, i) => `  - id: lib${i}\n    root: libs/lib${i}\n    description: ${"d".repeat(120)}`).join("\n");
    writeDescriptor(workspace, `schema: kinquiria.project/1\nproject:\n  title: Crowded\n  description: ${"x".repeat(1500)}\nlibraries:\n${libraries}\n`);
    writeFileSync(join(workspace, "state.json"), JSON.stringify({ workspace }));
    process.env.KINQUIRIA_UI_STATE = join(workspace, "state.json");
    const event = start();
    const { message } = await all.before_agent_start[0](event);
    assert.deepEqual(message, { customType: "grounding-rule", content: GROUNDING_RULE, display: false }, "it joins the turn as a message, for providers that forward no instructions");
    assert.deepEqual(event.systemPromptOptions.sections, { grounding_rule: GROUNDING_RULE }, "and the instructions, where the project's own words, which change, are not");
    const brief = await all.before_agent_start[1](start());
    assert.match(brief.message.content, /… \(cut; use project_describe\)/, "the brief itself was crowded enough to be cut");
  } finally {
    delete process.env.KINQUIRIA_UI_STATE;
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("without libraries there is nothing to consult, so no rule", async () => {
  const { pi, all } = host();
  projectExtension(pi);
  const workspace = mkdtempSync(join(tmpdir(), "project-norule-"));
  try {
    writeDescriptor(workspace, "schema: kinquiria.project/1\nproject:\n  title: Bare\n");
    writeFileSync(join(workspace, "state.json"), JSON.stringify({ workspace }));
    process.env.KINQUIRIA_UI_STATE = join(workspace, "state.json");
    const event = start();
    assert.equal(await all.before_agent_start[0](event), undefined);
    assert.deepEqual(event.systemPromptOptions.sections, {});
  } finally {
    delete process.env.KINQUIRIA_UI_STATE;
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("the brief joins the session once as a message, again only when it changes, never twice in a resumed session (issue #245)", async () => {
  const { pi, all } = host();
  projectExtension(pi);
  const briefHook = all.before_agent_start[1];
  const workspace = mkdtempSync(join(tmpdir(), "project-brief-"));
  const entries = [];
  const ctx = { sessionManager: { getBranch: () => entries } };
  const turn = async () => {
    const out = await briefHook(start(), ctx);
    if (out?.message) entries.push({ type: "custom_message", ...out.message });
    return out;
  };
  try {
    writeDescriptor(workspace, "schema: kinquiria.project/1\nproject:\n  title: Brief\n  description: wind turbines\nlibraries:\n  - id: a\n    root: libs/a\n");
    writeFileSync(join(workspace, "state.json"), JSON.stringify({ workspace }));
    process.env.KINQUIRIA_UI_STATE = join(workspace, "state.json");
    const first = await turn();
    assert.equal(first.message.customType, "project-brief");
    assert.equal(first.message.display, false);
    assert.match(first.message.content, /^The research project/);
    assert.match(first.message.content, /wind turbines/);
    assert.equal(await turn(), undefined, "the second turn adds nothing");
    assert.equal(await turn(), undefined);
    const resumed = [...entries];
    assert.equal(await briefHook(start(), { sessionManager: { getBranch: () => resumed } }), undefined, "a resumed session already holds it");
    writeDescriptor(workspace, "schema: kinquiria.project/1\nproject:\n  title: Brief\n  description: wind turbines\nlibraries:\n  - id: a\n    root: libs/a\n  - id: b\n    root: libs/b\n");
    const changed = await turn();
    assert.match(changed.message.content, /\bb\b/);
    assert.equal(await turn(), undefined, "the changed brief is sent once");
    assert.equal(entries.length, 2);
  } finally {
    delete process.env.KINQUIRIA_UI_STATE;
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("with no workspace the brief message is not sent, and the grounding rule still goes every turn", async () => {
  const { GROUNDING_RULE } = await import("../dist/delegation/grounding.js");
  const { pi, all } = host();
  projectExtension(pi);
  assert.equal(await all.before_agent_start[1](start(), {}), undefined);
  const workspace = mkdtempSync(join(tmpdir(), "project-rule-turns-"));
  try {
    writeDescriptor(workspace, "schema: kinquiria.project/1\nproject:\n  title: T\nlibraries:\n  - id: a\n    root: libs/a\n");
    writeFileSync(join(workspace, "state.json"), JSON.stringify({ workspace }));
    process.env.KINQUIRIA_UI_STATE = join(workspace, "state.json");
    for (let i = 0; i < 3; i++) assert.equal((await all.before_agent_start[0](start(), {})).message.content, GROUNDING_RULE);
  } finally {
    delete process.env.KINQUIRIA_UI_STATE;
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("the documents that nobody has put in a library are said, since no tool finds them", async () => {
  const { pi, all } = host();
  projectExtension(pi);
  const workspace = mkdtempSync(join(tmpdir(), "project-tool-"));
  const said = async () => (await all.before_agent_start[1](start(), { cwd: workspace }))?.message?.content ?? "";
  try {
    writeDescriptor(workspace, "schema: kinquiria.project/1\nproject:\n  id: p\n  title: P\n");
    assert.doesNotMatch(await said(), /Documents to review/);
const draft = (key) => ({ format: "bibtex", source: "refs.bib", libraryId: "p", adapterVersion: "1", payloadHash: key, entry: { position: 0, key, fields: { title: key }, problems: [] } });
    recordInboxDocuments(workspace, [draft("a"), draft("b")], "person:test", "2026-12-29T12:00:00.000Z");
    assert.match(await said(), /Documents to review, in the page Library: 2 imported documents wait/);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
