import assert from "node:assert/strict";
import { test } from "node:test";
import type { ThemeView } from "../src/renderer/views/library/taxonomy.ts";
import {
  type AssignmentRow,
  byState,
  type EditorDraft,
  moveChoices,
  parentChoices,
  parseEntries,
  rowView,
  saveParams,
  validateDraft,
} from "../src/renderer/views/library/taxonomy-editor.ts";

const theme = (id: string, label: string, extra: Record<string, unknown> = {}): ThemeView =>
  ({
    id,
    label,
    definition: "d",
    includes: [],
    excludes: [],
    reserved: false,
    isNew: false,
    counts: { confirmed: 0, proposed: 0, unstable: 0 },
    ...extra,
  }) as ThemeView;
const themes = [
  theme("a", "Fatigue models"),
  theme("a.b", "S–N", { parentId: "a" }),
  theme("a.b.c", "Deep", { parentId: "a.b" }),
  theme("z", "Other top"),
  theme("none", "none", { reserved: true }),
];
const draft = (extra: Partial<EditorDraft> = {}): EditorDraft => ({
  label: "New one",
  parentId: undefined,
  definition: "About it",
  includes: "",
  excludes: "",
  ...extra,
});

test("entries: one per line, trimmed, empties and repeats dropped, stored as normal forms", () => {
  assert.deepEqual(
    parseEntries("  Spectrum Loading \n\n\r\nspectrum-loading\nrainflow counting\n"),
    ["spectrum loading", "rainflow counting"],
  );
  // A concept id is kept as typed; anything else becomes its normal form.
  assert.deepEqual(parseEntries("c-12\nC-12"), ["c-12", "c 12"]);
  assert.deepEqual(parseEntries("   \n"), []);
  assert.deepEqual(parseEntries("§§"), ["§§"]);
});

test("parent choices leave out reserved routes, the theme and everything below it", () => {
  assert.deepEqual(
    parentChoices(themes, undefined).map((t) => t.id),
    ["a", "a.b", "a.b.c", "z"],
  );
  assert.deepEqual(
    parentChoices(themes, "a.b").map((t) => t.id),
    ["a", "z"],
  );
  assert.deepEqual(
    parentChoices(themes, "a").map((t) => t.id),
    ["z"],
  );
});

test("validation: name, definition, reserved parent, cycles, sibling twin", () => {
  assert.equal(validateDraft(draft(), themes, undefined), undefined);
  assert.match(validateDraft(draft({ label: "  " }), themes, undefined) ?? "", /needs a name/);
  assert.match(validateDraft(draft({ definition: " " }), themes, undefined) ?? "", /definition/);
  assert.match(validateDraft(draft({ parentId: "none" }), themes, undefined) ?? "", /reserved/);
  assert.match(validateDraft(draft({ parentId: "a.b.c" }), themes, "a") ?? "", /under itself/);
  assert.match(validateDraft(draft({ parentId: "a" }), themes, "a") ?? "", /under itself/);
  assert.match(
    validateDraft(draft({ label: "s–n", parentId: "a" }), themes, undefined) ?? "",
    /already a theme named “S–N”/,
  );
  // The same name elsewhere, or the theme itself, is fine.
  assert.equal(validateDraft(draft({ label: "S–N", parentId: "z" }), themes, undefined), undefined);
  assert.equal(validateDraft(draft({ label: "S–N", parentId: "a" }), themes, "a.b"), undefined);
});

test("save params: an edit carries the id, a new theme does not; none is a top level theme", () => {
  assert.deepEqual(saveParams(draft({ includes: "A b\nA b", excludes: "x" }), undefined), {
    theme: { label: "New one", definition: "About it", includes: ["a b"], excludes: ["x"] },
  });
  assert.deepEqual(saveParams(draft({ parentId: "a" }), "a.b").theme, {
    label: "New one",
    definition: "About it",
    includes: [],
    excludes: [],
    id: "a.b",
    parentId: "a",
  });
});

const source = (extra: Partial<AssignmentRow>): AssignmentRow => ({
  sourceRef: "r",
  title: "T",
  state: "proposed",
  origin: "rule",
  version: 2,
  by: "procedure:concept-rules",
  ts: "2026-10-20T09:00:00.000Z",
  ...extra,
});

test("row state maps to tag, line and Confirm title; a confirmed row has no Confirm", () => {
  const unstable = rowView(
    source({ state: "unstable", firstAuthor: "Anna Whitfield", year: 2021 }),
    3,
  );
  assert.deepEqual(
    [unstable.tag, unstable.icon, unstable.label],
    ["tag tag-warn", "alert", "Unstable"],
  );
  assert.equal(unstable.meta, "Whitfield 2021 · made under v2");
  assert.match(unstable.confirmTitle ?? "", /under v3/);
  const proposed = rowView(source({}), 3);
  assert.deepEqual([proposed.tag, proposed.icon, proposed.label], ["tag", "sparkle", "Proposed"]);
  assert.equal(proposed.meta, "proposed by rule");
  const confirmed = rowView(
    source({ state: "confirmed", by: "human:E. Firvida", year: 2019, firstAuthor: "Okonkwo" }),
    3,
  );
  assert.deepEqual(
    [confirmed.tag, confirmed.icon, confirmed.label],
    ["tag tag-solid", "user", "Confirmed"],
  );
  assert.equal(confirmed.meta, "Okonkwo 2019 · confirmed by E. Firvida");
  assert.equal(confirmed.confirmTitle, undefined);
});

test("move choices: other themes, then the reserved routes", () => {
  assert.deepEqual(
    moveChoices(themes, "a.b").map((c) => c.value),
    ["a", "a.b.c", "z", "none", "other", "unclear"],
  );
});

test("source rows: unstable first, then proposed, then confirmed, stable within a state", () => {
  const rows = [
    source({ sourceRef: "1", state: "confirmed" }),
    source({ sourceRef: "2", state: "proposed" }),
    source({ sourceRef: "3", state: "unstable" }),
    source({ sourceRef: "4", state: "proposed" }),
  ];
  assert.deepEqual(
    byState(rows).map((r) => r.sourceRef),
    ["3", "2", "4", "1"],
  );
});
