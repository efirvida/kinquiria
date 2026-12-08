import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { createLibrary, loadCatalogState } from "@kinquiria/library";
import { importWorks, writeProject } from "./index.js";

test("discovery admission obeys YAML read_only and ignores retained legacy after conversion", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "discover-policy-"));
  try {
    const root = join(workspace, "papers");
    createLibrary({ root, id: "papers", name: "Papers", ts: "2026-10-26T00:00:00Z" });
    writeProject(workspace, {
      schema: "kinquiria.project/1",
      project: { title: "Mine" },
      library_configuration: "project-yaml/1",
      libraries: [{ id: "papers", root: "papers", read_only: true }],
    });
    const legacy = join(workspace, "libraries.json");
    writeFileSync(
      legacy,
      JSON.stringify({ resolution: ["papers"], policies: { papers: { read_only: false } } }),
    );
    const yaml = layoutPath(workspace, "projectFile");
    const before = [yaml, legacy, join(root, "library.json")].map((p) => readFileSync(p, "utf8"));
    const state = loadCatalogState(root).state;
    await assert.rejects(importWorks({ workspace, libraryRoot: "papers", keys: [] }), {
      message: "library papers is read-only",
    });
    assert.deepEqual(loadCatalogState(root).state, state);
    assert.deepEqual(
      [yaml, legacy, join(root, "library.json")].map((p) => readFileSync(p, "utf8")),
      before,
    );
    writeProject(workspace, {
      schema: "kinquiria.project/1",
      project: { title: "Mine" },
      library_configuration: "project-yaml/1",
      libraries: [{ id: "papers", root: "papers", read_only: false }],
    });
    writeFileSync(
      legacy,
      JSON.stringify({ resolution: ["papers"], policies: { papers: { read_only: true } } }),
    );
    assert.deepEqual(await importWorks({ workspace, libraryRoot: "papers", keys: [] }), {
      imported: [],
      problems: [],
    });
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
