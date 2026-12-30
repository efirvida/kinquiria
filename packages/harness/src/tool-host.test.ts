import assert from "node:assert/strict";
import { test } from "node:test";
import { createToolHost, packageExtensions, type ToolExtension } from "./tool-host.js";

const context = { cwd: "/", hasUI: false, ui: { confirm: async () => false } };
interface Pi {
  registerTool(tool: object): void;
  on(event: string, hook: (event: { input: { n: number } }) => unknown): void;
}
const double = ((pi: Pi) => {
  pi.registerTool({
    name: "double",
    description: "Twice a number",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["n"],
      properties: { n: { type: "number" } },
    },
    execute: async (_id: string, { n }: { n: number }) => ({
      content: [{ type: "text", text: String(n * 2) }],
    }),
  });
}) as unknown as ToolExtension;
const checks = ((pi: Pi) => {
  pi.on("tool_call", ({ input }) => {
    if (input.n < 0) return { block: true, reason: "only what is above zero" };
    input.n += 1;
    return undefined;
  });
  pi.on("tool_result", () => ({ details: { seen: true } }));
}) as unknown as ToolExtension;

test("a call goes through the message format, the checks before it and the ones after it", async () => {
  const host = await createToolHost([double, checks]);
  const call = (given: object) => host.call("double", { ...given }, context, { id: "1" });
  const given = { n: 2 };
  const answer = await call(given);
  assert.deepEqual([answer.content[0]?.text, answer.details], ["6", { seen: true }]);
  assert.deepEqual(given, { n: 2 }, "what was given is not touched");
  await assert.rejects(call({ n: -1 }), /only what is above zero/);
  await assert.rejects(call({ n: "2" }), /\$\.n/);
  await assert.rejects(call({ n: 2, m: 1 }), /m/);
  await assert.rejects(host.call("treble", {}, context, { id: "2" }), /there is no tool treble/);
});

test("the extensions of the package register here as in a session of the agent", async () => {
  const names = (await createToolHost(await packageExtensions())).tools().map(({ name }) => name);
  for (const name of ["library_search_across", "library_read", "workspace_read"])
    assert.ok(names.includes(name), name);
});
