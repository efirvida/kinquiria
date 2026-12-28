import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import capabilities from "./capabilities.js";
import workspaceExtension from "./workspace.js";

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

test("workspace tools are read-only, start inactive, and are found under doc", async () => {
  const { pi, tools } = host();
  workspaceExtension(pi);
  capabilities(pi);
  for (const name of ["workspace_search", "workspace_read", "workspace_neighbors"]) {
    assert.equal(tools.get(name).defaultActive, false);
    assert.equal(tools.get(name).annotations.readOnlyHint, true);
  }
  const found = await tools.get("capability_search").execute("c", { namespace: "doc" });
  const ids = found.details.capabilities.map((c) => c.capability);
  for (const id of ["doc.workspace_search", "doc.workspace_read", "doc.workspace_neighbors"]) assert.ok(ids.includes(id), id);
});

test("a read result carries what was read, for the turn's trace", async () => {
  const { pi, tools } = host();
  workspaceExtension(pi);
  const workspace = mkdtempSync(join(tmpdir(), "ws-tools-"));
  try {
    mkdirSync(layoutPath(workspace, "notes"), { recursive: true });
    writeFileSync(layoutPath(workspace, "notes", "a.md"), "# A\nalpha\n");
    const out = await tools.get("workspace_read").execute("c", { workspace, id: "note:a" });
    assert.equal(out.details.read.id, "note:a");
    assert.match(out.details.read.revision, /^sha256:/);
  } finally { rmSync(workspace, { recursive: true, force: true }); }
});

test("the context card is added to the turn only when the workbench provides UI state", async () => {
  const { pi, hooks } = host();
  workspaceExtension(pi);
  const workspace = mkdtempSync(join(tmpdir(), "ws-card-"));
  const before = { state: process.env.KINQUIRIA_UI_STATE };
  try {
    delete process.env.KINQUIRIA_UI_STATE;
    assert.equal(hooks.before_agent_start({}), undefined);
    const file = join(workspace, "ui.json");
    writeFileSync(file, JSON.stringify({ workspace, activeView: "editor", selectedIds: ["note:a"] }));
    process.env.KINQUIRIA_UI_STATE = file;
    const out = hooks.before_agent_start({});
    assert.match(out.message.content, /Active view: editor/);
    assert.match(out.message.content, /note:a/);
    // The workbench in the same process says it directly, and that is newer than any file.
    globalThis[Symbol.for("kinquiria.looking")] = () => ({ workspace, activeView: "files", openFile: { path: "a.tex", revision: "sha256:1", selection: "line 2 column 1 to line 3 column 4" } });
    const live = hooks.before_agent_start({});
    assert.match(live.message.content, /Open file: a\.tex at sha256:1, selection line 2 column 1 to line 3 column 4/);
    // It is said again only when the person moved.
    const held = { sessionManager: { getBranch: () => [{ type: "custom_message", ...live.message }] } };
    assert.equal(hooks.before_agent_start({}, held), undefined);
  } finally {
    delete globalThis[Symbol.for("kinquiria.looking")];
    if (before.state === undefined) delete process.env.KINQUIRIA_UI_STATE; else process.env.KINQUIRIA_UI_STATE = before.state;
    rmSync(workspace, { recursive: true, force: true });
  }
});
