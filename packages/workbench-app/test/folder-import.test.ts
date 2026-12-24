import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fileRow,
  groupCounts,
  type ImportedFile,
  identification,
} from "../src/renderer/views/library/folder-import.ts";
import { when, whoIs } from "../src/renderer/views/library/library-import.ts";
import type { InboxRow } from "../src/renderer/views/library/types.ts";

const library = { importedTo: "thesis", name: (id: string) => `the library ${id}` };
const file = (fields: object) => ({ path: "papers/a.pdf", ...fields }) as ImportedFile;
const waiting = (fields: object = {}) =>
  ({
    id: "D-1",
    state: "waiting",
    format: "pdf",
    source: "papers/a.pdf",
    outcome: "identified",
    identifiedBy: { scheme: "doi" },
    typed: [],
    fields: { title: "A study", authors: ["Ruiz, J."], year: "2020", container: "Fatigue" },
    ...fields,
  }) as unknown as InboxRow;

test("a file of the result says what its document still needs", () => {
  const read = file({ status: "waiting", documentId: "D-1" });
  assert.equal(fileRow(read, waiting(), library).group, "ready");
  assert.match(
    fileRow(read, waiting(), library).meta,
    /^Ruiz, J\. · 2020 · Fatigue · Found by DOI$/,
  );
  assert.equal(
    fileRow(read, waiting({ outcome: "nothing", fields: {} }), library).group,
    "incomplete",
  );
  const held = waiting({ heldBy: { scheme: "doi", qualifiedRef: "lab:S-0001" } });
  assert.equal(fileRow(read, held, library).group, "confirm");
});

test("a file that is in a library, was not read, or whose document is gone says so", () => {
  const known = fileRow(file({ status: "skipped_known" }), undefined, library);
  assert.deepEqual([known.group, known.meta], ["known", "The same file is in the library thesis"]);
  const failed = fileRow(
    file({ status: "failed", reason: "The file is damaged." }),
    undefined,
    library,
  );
  assert.deepEqual([failed.group, failed.meta], ["failed", "The file is damaged."]);
  const gone = fileRow(file({ status: "waiting", documentId: "D-9" }), undefined, library);
  assert.deepEqual([gone.group, gone.label], [undefined, "Discarded"]);
  const promoted = waiting({ promotedTo: { libraryId: "lab", sourceId: "S-0002" } });
  const added = fileRow(file({ status: "waiting", documentId: "D-1" }), promoted, library);
  assert.equal(added.group, "known");
  assert.deepEqual(groupCounts([known, failed, gone, added]), {
    ready: 0,
    confirm: 0,
    incomplete: 0,
    failed: 1,
    known: 2,
  });
});

test("a typed value is a DOI when it looks like one, and a title otherwise", () => {
  const doi = { doi: "10.1016/j.ijfatigue.2021.106123" };
  assert.deepEqual(identification(" 10.1016/j.ijfatigue.2021.106123 "), doi);
  assert.deepEqual(identification("doi:10.1016/j.ijfatigue.2021.106123"), doi);
  assert.deepEqual(identification("https://doi.org/10.1016/j.ijfatigue.2021.106123"), doi);
  assert.deepEqual(identification("Fatigue of bonded joints"), {
    title: "Fatigue of bonded joints",
  });
  assert.ok("wrong" in identification("10.12"));
  assert.ok("wrong" in identification("  "));
});

test("the person at this workbench is called you, anyone else by name; a time reads as the mockups write it", () => {
  assert.equal(whoIs("app:workbench"), "you");
  assert.equal(whoIs("Ada Lovelace"), "Ada Lovelace");
  assert.equal(when("2026-10-31T11:04:00Z"), "2026-10-31 11:04");
  assert.equal(when("not a time"), "not a time");
});
