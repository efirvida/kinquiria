import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { layoutPath, MIGRATION_JOURNAL } from "./layout.js";
import { projectState } from "./project-state.js";

const made: string[] = [];
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), "kq-state-"));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("what a folder is to the application", () => {
  it("is none for an empty folder and for one with the person's files", () => {
    const dir = folder();
    assert.equal(projectState(dir), "none");
    writeFileSync(join(dir, "notes.md"), "x");
    assert.equal(projectState(dir), "none");
  });

  it("is a project when the descriptor is in the application's folder", () => {
    const dir = folder();
    mkdirSync(join(dir, ".kinquiria"));
    assert.equal(projectState(dir), "none");
    writeFileSync(layoutPath(dir, "projectFile"), "schema: x\n");
    assert.equal(projectState(dir), "project");
  });

  it("is legacy for a root project.yaml or a .workbench folder, and a project wins over both", () => {
    const root = folder();
    writeFileSync(join(root, "project.yaml"), "schema: x\n");
    assert.equal(projectState(root), "legacy");
    const hidden = folder();
    mkdirSync(join(hidden, ".workbench"));
    assert.equal(projectState(hidden), "legacy");
    mkdirSync(join(root, ".kinquiria"));
    writeFileSync(layoutPath(root, "projectFile"), "schema: x\n");
    assert.equal(projectState(root), "project");
  });

  it("is legacy while a migration has begun and not finished, whatever else is in the folder", () => {
    const root = folder();
    mkdirSync(join(root, ".kinquiria", "migration"), { recursive: true });
    writeFileSync(layoutPath(root, "projectFile"), "schema: x\n");
    assert.equal(projectState(root), "project");
    writeFileSync(join(root, MIGRATION_JOURNAL), "{}");
    assert.equal(projectState(root), "legacy");
    rmSync(join(root, MIGRATION_JOURNAL));
    assert.equal(projectState(root), "project");
  });
});
