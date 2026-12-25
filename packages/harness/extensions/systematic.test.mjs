import assert from "node:assert/strict";
import { test } from "node:test";
import systematic from "./systematic.js";

test("systematic_read names a review and a stage, is asked for, and needs a model of the session", async () => {
  const tools = [];
  systematic({ registerTool: (tool) => tools.push(tool) });
  const [tool] = tools;
  assert.equal(tool.name, "systematic_read");
  assert.equal(tool.defaultActive, false);
  assert.deepEqual(tool.parameters.required, ["workspace", "review", "stage"]);
  assert.ok(!("model" in tool.parameters.properties));
  await assert.rejects(
    tool.execute("c", { workspace: "/nowhere", review: "V-0001", stage: "abstract" }, undefined, undefined, {}),
    /a configured Pi model/,
  );
});
