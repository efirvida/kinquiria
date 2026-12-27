import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type AssignmentRow,
  type EditorDraft,
  parentChoices,
  pickerItems,
  saveParams,
  validateDraft,
  whyHere,
} from "../src/renderer/views/library/taxonomy-editor.ts";
import type { ThemeView } from "../src/renderer/views/library/theme-tree.ts";

const theme = (id: string, label: string, extra: Record<string, unknown> = {}): ThemeView =>
  ({
    id,
    label,
    definition: "d",
    includes: [],
    excludes: [],
    reserved: false,
    isNew: false,
    counts: { confirmed: 0, proposed: 0 },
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
  includes: [],
  excludes: [],
  ...extra,
});

test("the picker lists keywords by normal form and preferred terms by concept id", () => {
  const group = (extra: Record<string, unknown>) =>
    ({ normalForm: "", label: "", sourceCount: 0, kind: "keyword", ...extra }) as never;
  assert.deepEqual(
    pickerItems([
      group({ normalForm: "s n curve", label: "S–N curve", sourceCount: 19 }),
      group({
        normalForm: "fem",
        label: "FEM",
        sourceCount: 52,
        kind: "term",
        concept: { id: "C-0001" },
      }),
    ]),
    [
      { form: "s n curve", label: "S–N curve", count: 19 },
      { form: "C-0001", label: "FEM", count: 52, term: true },
    ],
  );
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
  assert.match(
    validateDraft(draft({ parentId: "none" }), themes, undefined) ?? "",
    /must be one of the themes/,
  );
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
  assert.deepEqual(saveParams(draft({ includes: ["a b", "C-0001"], excludes: ["x"] }), undefined), {
    theme: {
      label: "New one",
      definition: "About it",
      includes: ["a b", "C-0001"],
      excludes: ["x"],
    },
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
  by: "procedure:concept-rules",
  ts: "2026-10-20T09:00:00.000Z",
  ...extra,
});

test("the line under a reference says why it is in the theme", () => {
  const cited = { firstAuthor: "A. Okonkwo", year: 2019 };
  assert.equal(
    whyHere(source({ ...cited, matches: "S–N curve" })),
    "Okonkwo 2019 · has “S–N curve”",
  );
  assert.equal(whyHere(source(cited)), "Okonkwo 2019 · had one of its keywords");
  assert.equal(whyHere(source({ origin: "agent" })), "suggested by the agent");
  assert.equal(
    whyHere(source({ ...cited, state: "confirmed", origin: "person", by: "human:E. Firvida" })),
    "Okonkwo 2019 · confirmed by E. Firvida",
  );
});
