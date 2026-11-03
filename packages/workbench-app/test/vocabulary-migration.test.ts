import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hasMigration,
  libraryRows,
  type MigrationReport,
  movedBanner,
  movedRecordCount,
  movedRows,
  splitRows,
  stayedCount,
  stayedRows,
  themeReferenceCounts,
} from "../src/renderer/views/library/vocabulary-migration.ts";

/** The report `vocabulary.migration.plan` answers with (vocabulary-migration.html, step 1). */
const plan: MigrationReport = {
  libraries: [
    { library: "thesis", concepts: 18, proposals: 9, assertions: 4, taxonomy: true },
    { library: "fatigue-lab", concepts: 5, proposals: 2, assertions: 0, taxonomy: false },
  ],
  splits: [
    {
      kind: "concept",
      id: "C-0007",
      label: "finite element method",
      parts: [
        { library: "thesis", id: "C-0007", forms: ["finite element method", "fem"], refs: [] },
        { library: "fatigue-lab", id: "C-0012", forms: ["fe method"], refs: [] },
      ],
    },
  ],
  conflicts: [
    {
      kind: "concept",
      id: "C-0031",
      label: "cohesive zone",
      reason: "thesis holds a different preferred term with that label",
      library: "thesis",
    },
  ],
  skipped: [
    {
      kind: "concept",
      id: "P-0044",
      label: "fracture",
      reason: "needs Shared reading list, which is read-only",
      library: "Shared reading list",
    },
    { kind: "concept", id: "C-0009", label: "crack tip", reason: "printed in no library" },
  ],
  alreadyMigrated: 0,
  themeReferences: [
    {
      kind: "theme-reference",
      theme: "Fatigue models",
      side: "includes",
      id: "C-0001",
      action: "rewritten",
      to: ["C-0001"],
    },
    {
      kind: "theme-reference",
      theme: "Fatigue models",
      side: "excludes",
      id: "C-0002",
      action: "replaced",
      to: ["fem"],
    },
    {
      kind: "theme-reference",
      theme: "Loading",
      side: "includes",
      id: "C-0003",
      action: "dropped",
      to: [],
    },
  ],
};

const empty: MigrationReport = {
  libraries: [],
  splits: [],
  conflicts: [],
  skipped: [],
  alreadyMigrated: 0,
  themeReferences: [],
};

test("a project with nothing left to move shows no banner; anything to move does", () => {
  assert.equal(hasMigration(empty), false);
  assert.equal(hasMigration(plan), true);
  // Leftovers alone are still work: they have to be read before the files are archived.
  assert.equal(
    hasMigration({
      ...empty,
      skipped: [
        { kind: "concept", id: "C-0009", label: "crack tip", reason: "printed in no library" },
      ],
    }),
    true,
  );
  // An earlier run that moved everything leaves the project's files to archive, and says so.
  assert.equal(hasMigration({ ...empty, alreadyMigrated: 3 }), true);
});

test("per-library rows carry what each library takes, and add up to what moves", () => {
  assert.deepEqual(
    libraryRows(plan).map((row) => [
      row.library,
      row.concepts,
      row.proposals,
      row.assertions,
      row.taxonomy,
    ]),
    [
      ["thesis", 18, 9, 4, true],
      ["fatigue-lab", 5, 2, 0, false],
    ],
  );
  // Records are the preferred terms, proposals and keyword assertions; the theme tree is one per library.
  assert.equal(movedRecordCount(plan), 18 + 9 + 4 + 5 + 2);
});

test("theme references are counted by what happens to them, never by a guessed total", () => {
  assert.deepEqual(themeReferenceCounts(plan), { rewritten: 1, replaced: 1, dropped: 1 });
  assert.deepEqual(themeReferenceCounts(empty), { rewritten: 0, replaced: 0, dropped: 0 });
});

test("a split names its record by the label it has, and each part by its library, id and labels", () => {
  assert.deepEqual(splitRows(plan), [
    {
      id: "C-0007",
      kind: "concept",
      label: "finite element method",
      parts: [
        { library: "thesis", id: "C-0007", forms: ["finite element method", "fem"] },
        { library: "fatigue-lab", id: "C-0012", forms: ["fe method"] },
      ],
    },
  ]);
});

test("what stays in the project names each record by its label, lists a conflict apart from a leftover, with the reason the server gave", () => {
  assert.deepEqual(
    stayedRows(plan).map((row) => [row.label, row.id, row.conflict, row.reason]),
    [
      ["cohesive zone", "C-0031", true, "thesis holds a different preferred term with that label"],
      ["fracture", "P-0044", false, "needs Shared reading list, which is read-only"],
      ["crack tip", "C-0009", false, "printed in no library"],
    ],
  );
  assert.equal(stayedCount(plan), 3);
});

test("the moved banner counts what moved and what still waits, from the run's own report", () => {
  assert.deepEqual(movedBanner(plan), {
    title: "Moved into 2 libraries",
    body: "38 records moved. 3 stay in the project until you resolve or archive them.",
  });
  // A second run moves nothing and says exactly that, instead of repeating the first answer.
  assert.deepEqual(
    movedBanner({
      ...empty,
      alreadyMigrated: 38,
      conflicts: plan.conflicts,
      skipped: plan.skipped,
    }),
    {
      title: "Already moved",
      body: "Nothing was left to move. 3 records stay in the project anyway.",
    },
  );
  // With nothing left behind, the banner does not claim records are waiting.
  assert.deepEqual(movedBanner({ ...plan, conflicts: [], skipped: [] }), {
    title: "Moved into 2 libraries",
    body: "38 records moved.",
  });
});

test("moved rows name each library and what it took, in the report's order", () => {
  assert.deepEqual(movedRows(plan), [
    { library: "thesis", summary: "18 preferred terms · 9 proposals · 4 keywords · themes" },
    { library: "fatigue-lab", summary: "5 preferred terms · 2 proposals" },
  ]);
  assert.deepEqual(movedRows({ ...empty, alreadyMigrated: 2 }), []);
});
