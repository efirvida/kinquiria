import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { createLibrary, registerLibrary } from "@kinquiria/library";
import { createDescriptorKeeper } from "./project-descriptor.js";

const setup = () => {
  const dir = mkdtempSync(join(tmpdir(), "descriptor-"));
  const registry = join(dir, "user-data", "libraries.json"); // never the project's own libraries.json
  return { dir, registry, keeper: createDescriptorKeeper({ projectDir: dir, registry }) };
};

test("the file appears on first sync and registration never overrides authored selection", () => {
  const { dir, registry, keeper } = setup();
  try {
    assert.equal(keeper.sync(), undefined);
    assert.doesNotMatch(readFileSync(layoutPath(dir, "projectFile"), "utf8"), /thesis/);
    const root = join(dir, "libs", "thesis");
    createLibrary({ root, id: "thesis", name: "Thesis", ts: "2026-10-26T00:00:00Z" });
    registerLibrary({ registry, root });
    assert.equal(keeper.sync(), undefined);
    assert.doesNotMatch(readFileSync(layoutPath(dir, "projectFile"), "utf8"), /id: thesis/);
    assert.match(
      readFileSync(layoutPath(dir, "projectFile"), "utf8"),
      /library_configuration: project-yaml\/1/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a file the person broke is left untouched and the error comes back", () => {
  const { dir, keeper } = setup();
  try {
    const bad = "schema: kinquiria.project/9\nproject:\n  title: x\n";
    mkdirSync(layoutPath(dir, "applicationFolder"), { recursive: true });
    writeFileSync(layoutPath(dir, "projectFile"), bad);
    assert.match(keeper.sync() ?? "", /not supported/);
    assert.equal(readFileSync(layoutPath(dir, "projectFile"), "utf8"), bad);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
