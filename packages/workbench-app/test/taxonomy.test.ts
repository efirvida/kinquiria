import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bannerText,
  dayOf,
  historyLine,
  modeText,
  nameOfPerson,
  notesLines,
  pathOf,
  reassessmentTitle,
  statusItems,
  treeRows,
  type TaxonomyView,
} from "../src/renderer/views/library/taxonomy.ts";

const counts = (confirmed = 0, proposed = 0, unstable = 0) => ({ confirmed, proposed, unstable });
const theme = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  label: id,
  definition: `Definition ${id}`,
  includes: [],
  excludes: [],
  reserved: false,
  isNew: false,
  counts: counts(),
  ...extra,
});
const summary = (extra: Record<string, unknown> = {}) => ({
  sources: 214,
  reassessment: { total: 12, byVersion: [{ version: 2, count: 12 }] },
  confirmedInTheme: 61,
  confirmedInMoreThanOneTheme: 9,
  confirmedAssignments: 70,
  confirmedToReserved: 9,
  proposedOnly: 38,
  unstableOnly: 11,
  notClassified: 63,
  notRun: 32,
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

test("the banner names the versions the assignments were made under, and says nothing when none are", () => {
  assert.equal(
    bannerText(summary().reassessment),
    "12 assignments were made under v2 and need reassessment.",
  );
  assert.equal(
    bannerText({ total: 1, byVersion: [{ version: 1, count: 1 }] }),
    "1 assignment was made under v1 and needs reassessment.",
  );
  assert.equal(
    bannerText({
      total: 3,
      byVersion: [
        { version: 1, count: 1 },
        { version: 2, count: 2 },
      ],
    }),
    "3 assignments were made under v1 and v2 and need reassessment.",
  );
  assert.equal(bannerText({ total: 0, byVersion: [] }), undefined);
  assert.equal(
    reassessmentTitle(2, { total: 12, byVersion: [{ version: 2, count: 12 }] }),
    "2 assignments were made under v2 and need reassessment",
  );
});

test("the counting mode line says which assignments are counted", () => {
  assert.match(modeText("all"), /^Mode: all\./);
  assert.match(modeText("confirmed"), /^Mode: confirmed only\./);
});

test("the notes give every denominator and state that a source may sit under several themes", () => {
  const [head, rest, more] = notesLines(summary());
  assert.equal(head, "214 sources · 61 confirmed in at least one theme · 9 in 2+ themes");
  assert.equal(
    rest,
    "Also 9 confirmed to a reserved route · 38 proposed, not yet confirmed · 11 unstable · 63 not classified · 32 not run.",
  );
  assert.equal(
    more,
    "A source can sit under more than one theme, so theme rows add up to more than the sources: 70 confirmed assignments for 61 sources.",
  );
});

test("a person is shown by name, a day by its date", () => {
  assert.equal(nameOfPerson("human:efirvida"), "efirvida");
  assert.equal(nameOfPerson("procedure:concept-rules"), "procedure:concept-rules");
  assert.equal(dayOf("2026-10-20T11:00:00.000Z"), "2026-10-20");
  assert.equal(
    historyLine({
      version: 3,
      ts: "2026-10-20T11:00:00Z",
      what: "Excludes changed",
      approvedBy: "human:ada",
    }).time,
    "v3 · 10-20",
  );
});

test("the status bar shows the version, the theme count and what needs reassessment", () => {
  const view = {
    current: 3,
    approvedTs: "2026-10-20T11:00:00Z",
    themes: [theme("a"), theme("none", { reserved: true })],
    summary: summary(),
  } as unknown as TaxonomyView;
  const items = statusItems(view);
  assert.equal(items[0]?.text, "Taxonomy v3 · 1 theme");
  assert.equal(items[1]?.text, "12 need reassessment");
  assert.equal(
    statusItems({ versions: [], themes: [], summary: summary() } as unknown as TaxonomyView)[0]
      ?.text,
    "No taxonomy yet",
  );
});
