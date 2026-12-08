import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  ADOPTED_LAYOUT,
  defaultLocations,
  isInsideApplicationFolder,
  LAYOUT_ENTRIES,
  LEGACY_LAYOUT,
  layoutPath,
  layoutRelative,
  MIGRATION_FOLDER,
  MIGRATION_JOURNAL,
  VOCABULARY_ARCHIVE_PREFIX,
} from "./layout.js";

describe("the project layout (ADR-0067)", () => {
  it("has the same entries in the legacy and the adopted table", () => {
    assert.deepEqual(Object.keys(ADOPTED_LAYOUT).sort(), Object.keys(LEGACY_LAYOUT).sort());
    assert.deepEqual([...LAYOUT_ENTRIES].sort(), Object.keys(LEGACY_LAYOUT).sort());
  });

  it("keeps every application file of the adopted layout under the hidden folder, but the person's outputs", () => {
    const outside = new Set(["keptOutputs"]);
    for (const entry of LAYOUT_ENTRIES) {
      const path = ADOPTED_LAYOUT[entry];
      assert.equal(
        path === ADOPTED_LAYOUT.applicationFolder ||
          path.startsWith(`${ADOPTED_LAYOUT.applicationFolder}/`),
        !outside.has(entry),
        `${entry}: ${path}`,
      );
    }
    assert.equal(ADOPTED_LAYOUT.applicationFolder, ".kinquiria");
  });

  it("gives every entry its own path in each table", () => {
    // Only the kept outputs and their records share a path, in the legacy layout where the record sits beside the file.
    for (const table of [LEGACY_LAYOUT, ADOPTED_LAYOUT]) {
      const seen = new Map<string, string>();
      for (const entry of LAYOUT_ENTRIES) {
        const path = table[entry];
        const other = seen.get(path);
        if (other !== undefined)
          assert.deepEqual([other, entry].sort(), ["keptOutputRecords", "keptOutputs"]);
        seen.set(path, entry);
      }
    }
  });

  it("answers from the adopted table", () => {
    for (const entry of LAYOUT_ENTRIES) {
      assert.equal(layoutRelative(entry), ADOPTED_LAYOUT[entry]);
      assert.equal(layoutPath("/p", entry), join("/p", ADOPTED_LAYOUT[entry]));
    }
    assert.equal(layoutRelative("projectFile"), ".kinquiria/project.yaml");
  });

  it("adds segments under an entry", () => {
    assert.equal(layoutRelative("notes", "a.md"), `${ADOPTED_LAYOUT.notes}/a.md`);
    assert.equal(layoutRelative("notes", "a.md"), ".kinquiria/notes/a.md");
    assert.equal(
      layoutPath("/p", "keywords", "base.json"),
      join("/p", ADOPTED_LAYOUT.keywords, "base.json"),
    );
  });

  it("recognises a path in the application's folder, whatever its spelling", () => {
    const folder = ADOPTED_LAYOUT.applicationFolder;
    assert.equal(isInsideApplicationFolder(folder), true);
    assert.equal(isInsideApplicationFolder(`${folder}/sessions/s1.json`), true);
    assert.equal(isInsideApplicationFolder(`./${folder}/x`), true);
    assert.equal(isInsideApplicationFolder(`${folder}\\x`), true);
    assert.equal(isInsideApplicationFolder(`manuscript/${folder}`), false);
    assert.equal(isInsideApplicationFolder(`${folder}-copy/x`), false);
    assert.equal(isInsideApplicationFolder("analysis/a.ipynb"), false);
    assert.equal(isInsideApplicationFolder(""), false);
  });

  it("reads the path as the file system would: dots, climbing and case", () => {
    const folder = ADOPTED_LAYOUT.applicationFolder;
    assert.equal(isInsideApplicationFolder(`analysis/../${folder}/project.yaml`), true);
    assert.equal(isInsideApplicationFolder(`./${folder}/./x`), true);
    assert.equal(isInsideApplicationFolder(`${folder}//x`), true);
    assert.equal(isInsideApplicationFolder(folder.toUpperCase()), true);
    assert.equal(isInsideApplicationFolder(`${folder[0]}${folder.slice(1).toUpperCase()}/x`), true);
    assert.equal(isInsideApplicationFolder(`${folder}/../analysis/a.ipynb`), false);
    assert.equal(isInsideApplicationFolder(`../${folder}/x`), false);
    assert.equal(isInsideApplicationFolder(`a/../../${folder}`), false);
  });

  it("lists the default locations: the application's from the layout, the person's as plain folders", () => {
    const byName = new Map(defaultLocations().map((location) => [location.name, location.path]));
    assert.equal(byName.get("notes"), ADOPTED_LAYOUT.notes);
    assert.equal(byName.get("ledger"), ADOPTED_LAYOUT.ledger);
    assert.equal(byName.get("proposals"), ADOPTED_LAYOUT.proposals);
    for (const name of ["maps", "notebooks", "data", "manuscript"])
      assert.equal(isInsideApplicationFolder(byName.get(name) ?? ""), false, name);
    assert.equal(new Set(byName.keys()).size, defaultLocations().length);
  });

  it("keeps what a migration writes inside the application's folder, and refuses it as a file", () => {
    assert.equal(MIGRATION_FOLDER, `${ADOPTED_LAYOUT.applicationFolder}/migration`);
    assert.equal(MIGRATION_JOURNAL, `${MIGRATION_FOLDER}/journal.json`);
    assert.equal(isInsideApplicationFolder(MIGRATION_JOURNAL), true);
    assert.equal(isInsideApplicationFolder(`${VOCABULARY_ARCHIVE_PREFIX}20260101`), false);
  });
});
