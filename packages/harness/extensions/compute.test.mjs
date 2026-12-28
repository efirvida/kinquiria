import assert from "node:assert/strict";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { commandEnvironmentExtension, executeCompute, toldRun } from "../dist/index.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import compute from "./compute.js";
import capabilities from "./capabilities.js";

test("compute is lazy, discovered under compute, and cannot execute without a person's explicit grant", async t => {
  const tools = new Map();
  let active = [];
  const pi = { registerTool: x => { tools.set(x.name, x); if (x.defaultActive !== false) active.push(x.name); }, getAllTools: () => [...tools.values()], getActiveTools: () => active, setActiveTools: x => { active = x; } };
  compute(pi);
  capabilities(pi);
  assert.equal(tools.get("compute_execute").defaultActive, false);
  const search = await tools.get("capability_search").execute("s", { namespace: "compute" });
  assert.ok(search.details.capabilities.some(x => x.capability === "compute.execute"));
  await tools.get("capability_describe").execute("d", { capability: "compute.execute" });
  assert.ok(active.includes("compute_execute"));
  const root = realpathSync(mkdtempSync(join(tmpdir(), "compute-tool-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const request = { workspace: root, runsRoot: "runs", command: "echo ok", reads: [], writes: [], networkHosts: [], wallSeconds: 1 };
  await assert.rejects(tools.get("compute_execute").execute("e", request, undefined, undefined, { hasUI: false }), /needs a person/);
  const declined = await tools.get("compute_execute").execute("e", request, undefined, undefined, { hasUI: true, ui: { confirm: async (_title, message) => { assert.match(message, /echo ok/); assert.match(message, /Network: off/); return false; } } });
  assert.deepEqual(declined.details, { status: "declined" });
  assert.equal(existsSync(join(root, "runs")), false);
});

test("confirmed per-run grants use the actual inputs after confirmation; unavailability writes nothing", async t => {
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), "compute-confirm-")));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  writeFileSync(join(workspace, "input"), "before");
  writeFileSync(join(workspace, "output"), "");
  const request = { workspace, runsRoot: "runs", command: "echo approved", reads: ["input"], writes: ["output"], networkHosts: ["example.com:443"], wallSeconds: 1 };
  let executions = 0;
  const sandbox = { available: async () => true, execute: async r => {
    executions++;
    assert.deepEqual(r.reads, [join(workspace, "input")]);
    assert.deepEqual(r.writes, [join(workspace, "output")]);
    assert.deepEqual(r.networkHosts, ["example.com:443"]);
    return { exitCode: 0, stdout: "approved\n", stderr: "", isolation: { layers: ["bwrap"], status: "enforced" } };
  } };
  const asked = [];
  const ui = { hasUI: true, confirm: async (_title, _message, permission) => { asked.push(permission); writeFileSync(join(workspace, "input"), "after"); return true; } };
  const result = await executeCompute(request, { ui, sandbox, clock: () => 0 });
  assert.equal(result.status, "recorded");
  assert.deepEqual(asked, [
    { kind: "site", site: "example.com:443" },
    { kind: "command", command: "echo approved", seconds: 1, reads: ["input"], writes: ["output"], sites: ["example.com:443"] },
  ]);
  assert.equal(result.run.state, "done");
  assert.equal(result.run.inputs[join(workspace, "input")], `sha256:${createHash("sha256").update("after").digest("hex")}`);
  assert.equal(executions, 1);
  await assert.rejects(executeCompute({ ...request, runsRoot: "unavailable" }, { ui, sandbox: { ...sandbox, available: async () => false } }), /sandbox unavailable; execution refused/);
  assert.equal(existsSync(join(workspace, "unavailable")), false);
  assert.equal(executions, 1);
});

test("a command runs in the environment of the project, which the application names and the model cannot", async t => {
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), "compute-environment-")));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const hooks = [];
  const environment = { name: "fatigue-fe", prefix: "/envs/fatigue-fe", lock: "# platform: linux-64\n@EXPLICIT\nnumpy\n" };
  commandEnvironmentExtension(() => environment)({ on: (_event, handler) => hooks.push(handler) });
  const input = { workspace, runsRoot: "runs", command: "python3 a.py", wallSeconds: 1 };
  const other = {};
  hooks[0]({ toolName: "file_suggest", input: other });
  assert.deepEqual(other, {});
  hooks[0]({ toolName: "compute_execute", input });
  const sandbox = { available: async () => true, execute: async () => ({ exitCode: 0, stdout: "", stderr: "", isolation: { layers: ["bwrap"], status: "enforced" } }) };
  const said = [];
  const { run } = await executeCompute(input, { ui: { hasUI: true, confirm: async (_title, message) => { said.push(message); return true; } }, sandbox, clock: () => 0 });
  assert.match(said[0], /Environment: fatigue-fe, the one of the project/);
  assert.equal(run.environmentSnapshot.kind, "conda");
  assert.equal(run.environment.lock, environment.lock);
  // The model is told the name of the environment, not its packages, and the two ends of what is long.
  const told = toldRun({ status: "recorded", run: { ...run, outputs: { ...run.outputs, stdout: `first${"x".repeat(60_000)}last` } } }).run;
  assert.deepEqual(told.environment, { kind: "conda", name: "fatigue-fe" });
  assert.match(told.outputs.stdout, /^first.*characters left out.*last$/s);
  assert.ok(JSON.stringify(told).length < 25_000);
  let schema;
  compute({ registerTool: tool => { schema = tool.parameters; } });
  assert.equal(schema.additionalProperties, false);
  assert.equal("environment" in schema.properties, false);
});
