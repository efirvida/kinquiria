import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { guardManuscriptCall, type ManuscriptPort, manuscriptTools } from "./manuscript-tools.js";

const port = (suggest: ManuscriptPort["suggest"]): ManuscriptPort => ({
  list: async () => ["main.tex"],
  read: async (path) => ({
    path,
    text: Array.from({ length: 500 }, (_, i) => `l${i + 1}`).join("\n"),
  }),
  suggest,
});
const call = async (name: string, params: object, suggest: ManuscriptPort["suggest"]) => {
  const tool = manuscriptTools(port(suggest)).find((one) => one.name === name);
  return (await tool?.execute(params as never))?.details as Record<string, unknown>;
};
const never = async () => assert.fail("nothing is suggested");

test("a manuscript is read in parts, with the number of each line", async () => {
  const first = await call("manuscript_read", { path: "main.tex" }, never);
  assert.equal(first.next, 401);
  const rest = await call("manuscript_read", { path: "main.tex", from: 401 }, never);
  assert.match(String(rest.text), /^401: l401\n[\s\S]*\n500: l500$/);
  assert.equal(rest.next, undefined);
  assert.deepEqual(await call("manuscript_read", {}, never), { manuscripts: ["main.tex"] });
});

test("a suggestion says whether it waits, is blocked, or could not be made", async () => {
  const params = { path: "main.tex", quote: "l1", replacement: "l2", why: "Clearer." };
  const changes = [{ kind: "number" as const, change: "removed" as const, item: "12" }];
  const said = async (suggest: ManuscriptPort["suggest"]) =>
    (await call("manuscript_suggest", params, suggest)).status;
  assert.equal(
    await said(async () => ({ proposalId: "P-1", blocked: false, changes: [] })),
    "waiting",
  );
  assert.equal(await said(async () => ({ proposalId: "P-1", blocked: true, changes })), "blocked");
  assert.equal(await said(async () => Promise.reject(new Error("not found"))), "refused");
});

test("the general file tools do not write a manuscript, by name or by symlink", () => {
  const cwd = mkdtempSync(join(tmpdir(), "manuscript-tools-"));
  try {
    writeFileSync(join(cwd, "main.tex"), "x");
    symlinkSync(join(cwd, "main.tex"), join(cwd, "innocent.txt"));
    const refused = (tool: string, path: string) =>
      guardManuscriptCall(cwd, tool, { path })?.block ?? false;
    assert.equal(refused("write", "main.tex"), true);
    assert.equal(refused("edit", "@sections/New.TEX"), true);
    assert.equal(refused("write", "innocent.txt"), true);
    assert.equal(refused("read", "main.tex"), false);
    assert.equal(refused("write", "notes.md"), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
