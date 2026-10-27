import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import capabilities from "./capabilities.js";
import projectExtension from "./project.js";

function host() {
  const tools = new Map();
  const hooks = {};
  let active = new Set();
  const pi = {
    registerTool(tool) { tools.set(tool.name, tool); if (tool.defaultActive !== false) active.add(tool.name); },
    on(name, fn) { hooks[name] = fn; },
    getAllTools: () => [...tools.values()].map(({ name, description, parameters }) => ({ name, description, parameters })),
    getActiveTools: () => [...active],
    setActiveTools(names) { active = new Set(names.filter((n) => tools.has(n))); },
  };
  return { pi, tools, hooks };
}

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
  const { pi, tools, hooks } = host();
  projectExtension(pi);
  const workspace = mkdtempSync(join(tmpdir(), "project-tool-"));
  const state = join(workspace, "state.json");
  try {
    mkdirSync(join(workspace, "notes"));
    const out = await tools.get("project_describe").execute("c", { workspace, section: "locations" });
    assert.equal(out.details.derived, true);
    assert.equal(out.details.project.notes.path, "notes");
    writeFileSync(state, JSON.stringify({ workspace }));
    process.env.GS_UI_STATE = state;
    const hook = await hooks.before_agent_start({ systemPrompt: "base" });
    assert.match(hook.systemPrompt, /^base\nThe research project/);
    assert.match(hook.systemPrompt, /derived from the folder/);
    delete process.env.GS_UI_STATE;
    assert.equal(await hooks.before_agent_start({ systemPrompt: "base" }), undefined);
  } finally {
    delete process.env.GS_UI_STATE;
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("a broken project.yaml is said in the brief and does not fail the turn", async () => {
  const { pi, hooks } = host();
  projectExtension(pi);
  const workspace = mkdtempSync(join(tmpdir(), "project-bad-"));
  try {
    writeFileSync(join(workspace, "project.yaml"), "schema: gentle-science.project/9\nproject:\n  title: x\n");
    writeFileSync(join(workspace, "state.json"), JSON.stringify({ workspace }));
    process.env.GS_UI_STATE = join(workspace, "state.json");
    const hook = await hooks.before_agent_start({ systemPrompt: "base" });
    assert.match(hook.systemPrompt, /project.yaml could not be read: .*not supported/);
  } finally {
    delete process.env.GS_UI_STATE;
    rmSync(workspace, { recursive: true, force: true });
  }
});
