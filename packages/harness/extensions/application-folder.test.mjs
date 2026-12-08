import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import applicationFolder from "./application-folder.js";

test("the agent's file tools are refused on the application's folder through the session's hooks", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "app-folder-ext-")));
  try {
    mkdirSync(layoutPath(root, "applicationFolder"), { recursive: true });
    writeFileSync(layoutPath(root, "projectFile"), "name: p\n");
    const hooks = {};
    applicationFolder({ on: (name, fn) => { hooks[name] = fn; } });
    const ctx = { cwd: root };
    for (const [toolName, input] of [["read", { path: ".kinquiria/project.yaml" }], ["write", { path: ".kinquiria/project.yaml", content: "x" }], ["edit", { path: "./.kinquiria/project.yaml" }], ["ls", { path: ".kinquiria" }]]) {
      const answer = await hooks.tool_call({ toolName, input }, ctx);
      assert.equal(answer.block, true, toolName);
      assert.match(answer.reason, /belongs to the application/);
    }
    assert.equal(await hooks.tool_call({ toolName: "read", input: { path: "notes.md" } }, ctx), undefined);
    const listed = await hooks.tool_result({ toolName: "ls", input: {}, content: [{ type: "text", text: ".kinquiria/\nanalysis/" }] }, ctx);
    assert.deepEqual(listed, { content: [{ type: "text", text: "analysis/" }] });
    assert.equal(await hooks.tool_result({ toolName: "ls", input: {}, content: [{ type: "text", text: "analysis/" }] }, ctx), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
