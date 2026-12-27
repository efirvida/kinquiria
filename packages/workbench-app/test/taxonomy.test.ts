import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dayOf,
  foldRows,
  formsOf,
  historyLine,
  nameOfPerson,
  pathOf,
  treeRows,
} from "../src/renderer/views/library/theme-tree.ts";

const counts = (confirmed = 0, proposed = 0) => ({ confirmed, proposed });
const theme = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  label: id,
  definition: `Definition ${id}`,
  includes: [],
  excludes: [],
  includeForms: [],
  excludeForms: [],
  reserved: false,
  counts: counts(),
  ...extra,
});
test("the tree lists a parent before its children and reserved routes apart", () => {
  const themes = [
    theme("a"),
    theme("b"),
    theme("a.x", { parentId: "a" }),
    theme("none", { reserved: true }),
  ];
  const { rows, reserved } = treeRows(themes);
  assert.deepEqual(
    rows.map((r) => [r.theme.id, r.depth, r.parent]),
    [
      ["a", 0, true],
      ["a.x", 1, false],
      ["b", 0, false],
    ],
  );
  assert.deepEqual(
    reserved.map((t) => t.id),
    ["none"],
  );
});

test("the path of a theme runs from its top parent down to its label", () => {
  const themes = [
    theme("loading", { label: "Loading and spectra" }),
    theme("loading.va", { label: "Variable-amplitude loading", parentId: "loading" }),
  ];
  assert.deepEqual(
    pathOf(themes, "loading.va").map((t) => t.label),
    ["Loading and spectra", "Variable-amplitude loading"],
  );
});

test("folding a theme hides everything below it, and only that", () => {
  const themes = [
    theme("a"),
    theme("a.x", { parentId: "a" }),
    theme("a.x.y", { parentId: "a.x" }),
    theme("b"),
    theme("b.z", { parentId: "b" }),
  ];
  const { rows } = treeRows(themes);
  const hidden = (folded: string[]) =>
    foldRows(rows, new Set(folded))
      .filter((row) => row.hidden)
      .map((row) => row.theme.id);
  assert.deepEqual(hidden([]), []);
  assert.deepEqual(hidden(["a"]), ["a.x", "a.x.y"]);
  assert.deepEqual(hidden(["a.x"]), ["a.x.y"]);
  assert.deepEqual(hidden(["a", "b"]), ["a.x", "a.x.y", "b.z"]);
  // A folded theme inside a folded one changes nothing.
  assert.deepEqual(hidden(["a", "a.x"]), ["a.x", "a.x.y"]);
});

test("Includes come from the server's resolved forms, else from the raw entries", () => {
  const resolved = { entry: "C-0001", kind: "concept", label: "FEM", sources: 52 };
  assert.deepEqual(
    formsOf(theme("a", { includes: ["C-0001"], includeForms: [resolved] }) as never, "includes"),
    [resolved],
  );
  assert.deepEqual(
    formsOf(theme("a", { excludes: ["x"], excludeForms: [] }) as never, "excludes"),
    [{ entry: "x", kind: "keyword", label: "x", sources: 0 }],
  );
});

test("a person is shown by name, a day by its date", () => {
  assert.equal(nameOfPerson("human:efirvida"), "efirvida");
  assert.equal(dayOf("2026-10-20T11:00:00.000Z"), "2026-10-20");
});

test("the history: added under its parent, changed by what it gained and lost, moved, renamed, deleted", () => {
  const themes = [
    theme("fatigue", { label: "Fatigue models" }),
    theme("fatigue.czm", {
      label: "Cohesive zone models",
      parentId: "fatigue",
      includeForms: [
        { entry: "C-0002", kind: "concept", label: "cohesive zone model", sources: 4 },
      ],
    }),
  ] as never[];
  const snap = (id: string, label: string, extra: Record<string, unknown> = {}) => ({
    id,
    label,
    definition: "d",
    includes: [],
    excludes: [],
    ...extra,
  });
  const line = (change: Record<string, unknown>) => {
    const { theme: name, what } = historyLine(
      {
        by: "human:ada",
        ts: "2026-10-20T09:00:00.000Z",
        themeId: "x",
        what: "w",
        ...change,
      } as never,
      themes,
    );
    return `${name}: ${what}`;
  };
  const saved = "taxonomy.theme.saved";
  assert.equal(
    line({ kind: saved, after: snap("c", "Cohesive zone models", { parentId: "fatigue" }) }),
    "Cohesive zone models: added under Fatigue models",
  );
  assert.equal(line({ kind: saved, after: snap("l", "Loading") }), "Loading: added");
  assert.equal(
    line({
      kind: saved,
      before: snap("d", "Damage", { includes: ["C-0002"] }),
      after: snap("d", "Damage", { includes: ["damage mechanics"], excludes: ["thermal cycling"] }),
    }),
    "Damage: includes damage mechanics, no longer includes cohesive zone model, and excludes thermal cycling",
  );
  assert.equal(
    line({
      kind: saved,
      before: snap("l", "Loading"),
      after: snap("l", "Loading and spectra", { parentId: "fatigue" }),
    }),
    "Loading and spectra: renamed from Loading and moved under Fatigue models",
  );
  assert.equal(
    line({ kind: "taxonomy.theme.moved", what: "Moved down", after: snap("l", "Loading") }),
    "Loading: moved down",
  );
  assert.equal(
    line({ kind: "taxonomy.theme.deleted", before: snap("o", "Old theme") }),
    "Old theme: deleted",
  );
  assert.equal(
    line({ kind: "taxonomy.assign.added", themeId: "fatigue", count: 2 }),
    "Fatigue models: 2 references added by hand",
  );
  assert.equal(
    line({ kind: "taxonomy.assign.confirmed", themeId: "fatigue", count: 1, title: "Paper A" }),
    "Fatigue models: Paper A confirmed",
  );
  assert.equal(
    line({
      kind: "taxonomy.assign.moved",
      themeId: "fatigue",
      title: "Paper A",
      fromThemeId: "fatigue.czm",
    }),
    "Fatigue models: Paper A moved here from Cohesive zone models",
  );
});
