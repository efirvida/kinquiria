import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { memoryLine, writeProject } from "../dist/index.js";
import memoryExtension from "./memory.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const MEMORY = ["memory_search", "memory_get", "memory_save"];
const front = (posture, key) => (readFileSync(join(root, "agents", `${posture}.md`), "utf8").match(new RegExp(`^${key}:(.*)$`, "m"))?.[1] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const toolsOf = (posture) => front(posture, "tools");

function host() {
  const tools = new Map();
  const hooks = {};
  return { pi: { registerTool: (t) => tools.set(t.name, t), on: (n, fn) => { hooks[n] = fn; } }, tools, hooks };
}

test("blind postures never get memory; the others list it and load the extension that provides it (ADR-0024 decision 4)", () => {
  for (const blind of ["reviewer", "judge"]) {
    for (const name of MEMORY) assert.ok(!toolsOf(blind).includes(name), `${blind} lists ${name}`);
    assert.ok(!front(blind, "extensions").includes("../extensions/memory.js"), `${blind} loads memory`);
  }
  // The scout's charter is read-only (ADR-0012), and the reader reads papers of strangers (ADR-0078): neither saves.
  const expected = { scout: ["memory_search", "memory_get"], reader: ["memory_search", "memory_get"], analyst: MEMORY, writer: MEMORY };
  for (const [posture, names] of Object.entries(expected)) {
    assert.deepEqual(toolsOf(posture).filter((n) => n.startsWith("memory_")), names, posture);
    assert.ok(front(posture, "extensions").includes("../extensions/memory.js"), `${posture} does not load memory`);
  }
});

test("the tools take no project or workspace argument: the session's directory decides", () => {
  const { pi, tools } = host();
  memoryExtension(pi);
  for (const name of MEMORY) {
    const props = Object.keys(tools.get(name).parameters.properties);
    assert.ok(!props.includes("project") && !props.includes("workspace"), name);
  }
  assert.equal(tools.get("memory_search").annotations.readOnlyHint, true);
  assert.equal(tools.get("memory_save").annotations.readOnlyHint, false);
});

test("the line about memory names only the tools of the agent, and one without them is told nothing", async () => {
  const { pi, tools, hooks } = host();
  let active = ["read"];
  pi.getActiveTools = () => active;
  memoryExtension(pi);
  assert.deepEqual([...tools.keys()], [...MEMORY, "memory_conclude"]);
  assert.equal(await hooks.before_agent_start({}, { cwd: tmpdir() }), undefined);
  assert.match(memoryLine(true, (name) => name === "memory_search"), /^(?!.*memory_(save|conclude)).*memory_search/);
  assert.match(memoryLine(true), /memory_save.*memory_conclude/);
  // What a conversation came to is said by the agent that had it, never by a helper.
  for (const posture of ["scout", "reader", "analyst", "writer"]) assert.ok(!toolsOf(posture).includes("memory_conclude"));
});

test("without project.yaml the tool and the turn both say memory is unavailable", async () => {
  const { pi, tools, hooks } = host();
  memoryExtension(pi);
  const cwd = mkdtempSync(join(tmpdir(), "mem-ext-"));
  try {
    const out = await tools.get("memory_search").execute("c", { query: "x" }, undefined, undefined, { cwd });
    assert.equal(out.details.status, "unavailable");
    const { message } = await hooks.before_agent_start({}, { cwd });
    assert.match(message.content, /^Project memory: unavailable \(the project has no project.yaml/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("a conversation that began while the memory was late is told what it holds in its next turn, once", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "memory-ext-"));
  writeProject(cwd, { schema: "kinquiria.project/1", project: { id: "thesis", title: "Thesis" } });
  let late = true;
  const server = createServer((request, response) => {
    if (late) return;
    const project = new URL(request.url ?? "/", "http://x").searchParams.get("project");
    const rule = { id: 1, project, type: "person", title: "Units", content: "Always SI", updated_at: "2026-12-29 10:00:00" };
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(request.url?.startsWith("/observations") ? [rule] : {}));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", () => done(undefined)));
  const before = process.env.KINQUIRIA_ENGRAM_URL;
  process.env.KINQUIRIA_ENGRAM_URL = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;
  try {
    const { pi, hooks } = host();
    memoryExtension(pi);
    const branch = [];
    const turn = async () => {
      const answer = await hooks.before_agent_start({}, { cwd, sessionManager: { getSessionId: () => "c1", getBranch: () => branch } });
      if (answer !== undefined) branch.push({ type: "custom_message", ...answer.message });
      return answer?.message.content;
    };
    assert.match(await turn(), /^Project memory: unavailable/);
    late = false;
    assert.match(await turn(), /Units: Always SI/);
    assert.equal(await turn(), undefined);
  } finally {
    if (before === undefined) delete process.env.KINQUIRIA_ENGRAM_URL;
    else process.env.KINQUIRIA_ENGRAM_URL = before;
    server.closeAllConnections();
    server.close();
    rmSync(cwd, { recursive: true, force: true });
  }
});
