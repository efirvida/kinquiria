import assert from "node:assert/strict";
import { test } from "node:test";
import problems from "./problems.js";

test("problems_propose asks for the exact words, takes no model from the agent and only proposes", async () => {
  const tools = [];
  problems({ registerTool: (tool) => tools.push(tool) });
  const [tool] = tools;
  assert.equal(tool.name, "problems_propose");
  assert.equal(tool.defaultActive, false);
  assert.ok(!("model" in tool.parameters.properties));
  assert.deepEqual(tool.parameters.properties.works.items.required, ["sourceId", "relation", "page", "quote"]);
  await assert.rejects(
    tool.execute("c", { workspace: "/nowhere", libraryRoot: "lib", text: "x", works: [] }, undefined, undefined, { cwd: "/nowhere" }),
    /which model is working/,
  );
});

test("problems_same needs two problems and a reason, and takes no model from the agent", async () => {
  const tools = [];
  problems({ registerTool: (tool) => tools.push(tool) });
  const tool = tools.find(({ name }) => name === "problems_same");
  assert.equal(tool.defaultActive, false);
  assert.deepEqual(tool.parameters.required, ["problem", "other", "why"]);
  assert.match("P-012", new RegExp(tool.parameters.properties.problem.pattern));
  await assert.rejects(
    tool.execute("c", { workspace: "/nowhere", libraryRoot: "lib", problem: "P-001", other: "P-002", why: "x" }, undefined, undefined, { cwd: "/nowhere" }),
    /which model is working/,
  );
});
