import assert from "node:assert/strict";
import { test } from "node:test";
import {
  keywordGroupList,
  keywordOptions,
  provenanceIndex,
} from "../src/renderer/views/library/keyword-group-list.ts";
import {
  buildKeywordIndex,
  type ConceptView,
} from "../src/renderer/views/library/keyword-index.ts";
import { EMPTY_SELECTION, move, pick, reconcile } from "../src/renderer/views/library/selection.ts";
import type { SourceRow } from "../src/renderer/views/library/types.ts";

const row = (qualifiedRef: string, keywords: string[]) => ({ qualifiedRef, keywords }) as SourceRow;
const fem: ConceptView = {
  id: "c-fem",
  preferredLabel: "FEM",
  forms: ["finite element method", "fem", "metodo de elementos finitos"],
  createdBy: "human",
  createdTs: "2026-01-01",
  history: [],
};
const index = buildKeywordIndex([
  row("l:1", ["finite element method", "FEM", "finite-element method"]),
  row("l:2", ["metodo de elementos finitos"]),
  row("l:3", ["other keywords"]),
]);

test("S5 exact FEM example: four printed variants become one FEM plus only ungrouped words", () => {
  const rows = keywordGroupList(index.groups, [fem]);
  assert.deepEqual(
    rows.map((r) => r.normalForm),
    ["FEM", "other keyword"],
  );
  assert.equal(rows[0]!.concept?.id, "c-fem");
  assert.equal(rows[0]!.sourceCount, 2);
  assert.deepEqual(rows[0]!.forms, fem.forms);
  assert.equal(rows[0]!.labels.length, 0, "member labels belong in dock/editor, not default rows");
  assert.equal(index.labelCount, 5, "original printed forms remain stored for expansion");
});

test("collapsed rows preserve alias-independent selection, modifiers and keyboard order", () => {
  const rows = keywordGroupList(index.groups, [fem]);
  const ids = rows.map((r) => r.id);
  const selected = pick(EMPTY_SELECTION, ids, ids[0]!);
  const multiple = pick(selected, ids, ids[1]!, { toggle: true });
  assert.deepEqual(multiple.selected, ids);
  assert.deepEqual(move(selected, ids, 1, true).selected, ids);
  assert.equal(move(selected, ids, 1, false).primary, ids[1]);
  const renamed = keywordGroupList(index.groups, [{ ...fem, preferredLabel: "New alias" }]);
  assert.equal(
    reconcile(
      selected,
      renamed.map((r) => r.id),
    ).primary,
    selected.primary,
  );
  assert.equal(keywordGroupList(index.groups, [fem]).filter((r) => !r.concept).length, 1);
});

test("S4/S5 project scope keeps newly created groups with no source members visible", () => {
  const unrelated = buildKeywordIndex([row("l:other", ["unrelated"])]);
  const rows = keywordGroupList(unrelated.groups, [fem], { includeEmpty: true });
  assert.deepEqual(
    rows.map((item) => item.normalForm),
    ["unrelated", "FEM"],
  );
  const empty = rows.find((item) => item.concept?.id === fem.id)!;
  assert.equal(empty.id, "group:c-fem");
  assert.equal(empty.sourceCount, 0);
  assert.equal(empty.sources.size, 0);
  assert.deepEqual(empty.forms, fem.forms);
  assert.deepEqual(empty.labels, []);
  assert.deepEqual(
    keywordGroupList(unrelated.groups, [fem], { includeEmpty: false }).map(
      (item) => item.normalForm,
    ),
    ["unrelated"],
  );
  assert.deepEqual(
    keywordGroupList([], [fem], { includeEmpty: true }).map((item) => item.normalForm),
    ["FEM"],
  );
  assert.deepEqual(fem.forms, ["finite element method", "fem", "metodo de elementos finitos"]);
});

test("including empty project groups does not duplicate groups with members or inflate union counts", () => {
  const rows = keywordGroupList(index.groups, [fem], { includeEmpty: true });
  assert.equal(rows.filter((item) => item.concept?.id === fem.id).length, 1);
  assert.equal(rows[0]!.sourceCount, 2);
  assert.deepEqual([...rows[0]!.sources].sort(), ["l:1", "l:2"]);
  assert.deepEqual(
    rows.map((item) => item.normalForm),
    ["FEM", "other keyword"],
  );
});

test("groups span scope but only present members count, and ungrouped behavior survives", () => {
  const rows = keywordGroupList([index.groups.find((g) => g.normalForm === "fem")!], [fem]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.sourceCount, 1);
  assert.deepEqual(rows[0]!.forms, fem.forms);
  assert.deepEqual(
    keywordGroupList(index.groups, []).map((r) => r.normalForm),
    index.groups.map((g) => g.normalForm),
  );
  assert.deepEqual(keywordGroupList([], [fem]), [], "groups outside selected scope are omitted");
});

test("keywords.html rows: a preferred term lists its variants with their own counts, and origins are counted per row", () => {
  const rows = keywordGroupList(index.groups, [fem]);
  const term = rows.find((item) => item.kind === "term")!;
  assert.deepEqual(
    term.members.map((member) => [member.form, member.count]),
    [
      ["finite element method", 1],
      ["fem", 1],
      ["metodo de elementos finitos", 1],
    ],
  );
  assert.deepEqual(term.members[0]!.printed, ["finite element method", "finite-element method"]);
  assert.deepEqual(
    [term.extracted, term.inferred, term.manual],
    [2, 0, 0],
    "only extracted keywords are stored today",
  );
  const loose = rows.find((item) => item.kind === "keyword")!;
  assert.deepEqual(
    loose.members.map((member) => member.form),
    [loose.normalForm],
  );
});

test("the term editor lists every keyword of the scope and every variant of a preferred term, most documents first", () => {
  const unrelated = buildKeywordIndex([row("l:other", ["unrelated"])]);
  assert.deepEqual(
    keywordOptions(unrelated.groups, [fem]).map((option) => option.form),
    ["unrelated", "fem", "finite element method", "metodo de elementos finitos"],
  );
});

test("keywords.provenance adds the origins per keyword and the keywords no source prints", () => {
  const prov = (
    normalForm: string,
    documentCount: number,
    extracted: number,
    inferred: number,
    manual: number,
    written = false,
  ) =>
    [
      normalForm,
      {
        normalForm,
        documentCount,
        extracted,
        inferred,
        manual,
        forms: [],
        assertions: written
          ? [{ origin: "manual" as const, by: "human:E. Firvida", ts: "2026-10-30T10:00:00Z" }]
          : [],
      },
    ] as const;
  const provenance = new Map([
    prov("fem", 3, 1, 2, 0),
    prov("finite element method", 1, 1, 0, 0),
    prov("scarf repair", 0, 0, 0, 0, true),
    prov("damage accumulation", 4, 0, 4, 0),
  ]);
  const rows = keywordGroupList(index.groups, [fem], { provenance });
  const term = rows.find((item) => item.kind === "term")!;
  assert.deepEqual([term.extracted, term.inferred, term.manual], [2, 2, 0]);
  assert.equal(
    term.sourceCount,
    4,
    "documents: the two extracted ones counted once, plus the two inferred",
  );
  const written = rows.find((item) => item.normalForm === "scarf repair")!;
  assert.equal(written.sourceCount, 0);
  assert.equal(written.written, true);
  assert.deepEqual(written.members[0]!.printed, [], "no source prints a keyword a person wrote");
  assert.deepEqual(rows.find((item) => item.normalForm === "damage accumulation")!.inferred, 4);
  assert.deepEqual(
    keywordOptions(index.groups, [fem], provenance).find(
      (option) => option.form === "scarf repair",
    ),
    { form: "scarf repair", label: "scarf repair", count: 0 },
  );
});

test("with no library asked for, the provenance of a keyword in two libraries is summed into one row", () => {
  const row = (libraryId: string, documentCount: number, extracted: number) => ({
    normalForm: "fem",
    libraryId,
    documentCount,
    extracted,
    inferred: 0,
    manual: 0,
    forms: [{ label: `FEM ${libraryId}` }],
    assertions: [],
  });
  const merged = provenanceIndex([row("thesis", 3, 3), row("lab", 2, 2)] as never);
  assert.equal(merged.size, 1);
  assert.deepEqual([merged.get("fem")!.documentCount, merged.get("fem")!.extracted], [5, 5]);
  assert.deepEqual(
    merged.get("fem")!.forms.map((form) => form.label),
    ["FEM thesis", "FEM lab"],
  );
});
