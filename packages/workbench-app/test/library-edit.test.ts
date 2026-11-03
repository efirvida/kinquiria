import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addedKeywords,
  hasChanges,
  heldKeywordLabel,
  loadedValues,
  markOf,
  planEdit,
  refusalFrom,
  typedFields,
} from "../src/renderer/views/library/library-edit.ts";
import type { SourceDetail } from "../src/renderer/views/library/types.ts";

const detail = (metadata: Partial<SourceDetail["metadata"]> = {}): SourceDetail =>
  ({
    qualifiedRef: "thesis:S-0001",
    libraryId: "thesis",
    sourceId: "S-0001",
    metadata: {
      title: "A stiffness model",
      authors: ["C. Okonkwo", "M. Selvaggi"],
      identifiers: [
        { scheme: "doi", value: "10.1016/x.1", origin: "crossref" },
        { scheme: "isbn", value: "9780555599999", origin: "file" },
      ],
      keywords: ["fatigue", "adhesive joints"],
      venue: "Composite Structures",
      year: 2019,
      volume: "218",
      ...metadata,
    },
  }) as unknown as SourceDetail;

const none = new Set<never>();

test("the editor opens with what library.source reads, as text, and an empty keyword field", () => {
  const values = loadedValues(detail());
  assert.equal(values.title, "A stiffness model");
  assert.equal(values.authors, "C. Okonkwo; M. Selvaggi");
  assert.equal(values.year, "2019");
  assert.equal(values.venue, "Composite Structures");
  assert.equal(values.doi, "10.1016/x.1");
  assert.equal(values.isbn, "9780555599999");
  assert.equal(values.issn, "");
  assert.equal(values.keywords, "");
  assert.equal(values.type, "unknown");
  assert.equal(loadedValues(detail({ entryType: "article" })).type, "article");
});

test("the server's typed fields become the editor's field names", () => {
  const typed = typedFields(
    detail({
      typed: {
        by: "person",
        actor: "human:e",
        ts: "t",
        actionId: "a",
        fields: ["title", "container", "entryType"],
        resolved: false,
      },
    } as never),
  );
  assert.deepEqual([...typed].sort(), ["title", "type", "venue"]);
  assert.equal(typedFields(detail()).size, 0);
});

test("nothing changed sends nothing", () => {
  const loaded = loadedValues(detail());
  const plan = planEdit(loaded, { ...loaded }, none, ["fatigue"]);
  assert.deepEqual(plan, { fields: {}, clear: [] });
  assert.equal(hasChanges(plan), false);
});

test("only the changed fields are sent, under the server's names", () => {
  const loaded = loadedValues(detail());
  const plan = planEdit(
    loaded,
    {
      ...loaded,
      title: "A new title",
      volume: "219",
      pages: "1–9",
      venue: "Other Journal",
      type: "book",
    },
    none,
    [],
  );
  assert.deepEqual(plan.fields, {
    title: "A new title",
    volume: "219",
    pages: "1–9",
    container: "Other Journal",
    entryType: "book",
  });
  assert.deepEqual(plan.clear, []);
  assert.equal(hasChanges(plan), true);
});

test("authors are sent as a list, split on semicolons", () => {
  const loaded = loadedValues(detail());
  const plan = planEdit(loaded, { ...loaded, authors: "A. One; B. Two ;" }, none, []);
  assert.deepEqual(plan.fields, { authors: ["A. One", "B. Two"] });
});

test("a cleared field goes in clear, never as an empty value; the clear of an empty field is dropped", () => {
  const loaded = loadedValues(detail());
  const plan = planEdit(
    loaded,
    { ...loaded, volume: "" },
    new Set(["volume", "pages", "venue"] as const),
    [],
  );
  assert.deepEqual(plan.fields, {});
  assert.deepEqual([...plan.clear].sort(), ["container", "volume"]);
});

test("the title and the keywords cannot be cleared", () => {
  const loaded = loadedValues(detail());
  const plan = planEdit(loaded, loaded, new Set(["title", "keywords"] as const), []);
  assert.deepEqual(plan, { fields: {}, clear: [] });
});

test("a field emptied by hand is not sent and not cleared", () => {
  const loaded = loadedValues(detail());
  assert.deepEqual(planEdit(loaded, { ...loaded, year: "  " }, none, []), {
    fields: {},
    clear: [],
  });
});

test("keywords: only new ones are sent, each once, the held ones stay", () => {
  assert.deepEqual(
    addedKeywords(
      ["fatigue", "Adhesive Joints"],
      "adhesive joints, weld seam; Weld Seam, , bond line",
    ),
    ["weld seam", "bond line"],
  );
  const loaded = loadedValues(detail());
  const plan = planEdit(loaded, { ...loaded, keywords: "fatigue, weld seam" }, none, [
    "fatigue",
    "adhesive joints",
  ]);
  assert.deepEqual(plan.fields, { keywords: ["weld seam"] });
  assert.equal(
    hasChanges(planEdit(loaded, { ...loaded, keywords: "fatigue" }, none, ["fatigue"])),
    false,
  );
});

test("a field is marked: typed by you, from the record, not read, cleared, or not changed", () => {
  assert.deepEqual(markOf("volume", "218", "218", false, false), {
    state: "read",
    label: "From the record",
  });
  assert.deepEqual(markOf("volume", "218", "219", false, false), {
    state: "typed",
    label: "Typed by you",
  });
  assert.deepEqual(markOf("doi", "10.1/x", "10.1/x", false, true), {
    state: "typed",
    label: "Typed by you",
  });
  assert.deepEqual(markOf("issn", "", "", false, false), { state: "none", label: "Not read" });
  assert.deepEqual(markOf("type", "unknown", "unknown", false, false), {
    state: "none",
    label: "Not read",
  });
  assert.deepEqual(markOf("pages", "1–9", "", true, false), {
    state: "cleared",
    label: "Cleared when you save",
  });
  assert.equal(markOf("year", "2019", "", false, false).state, "kept");
  assert.equal(markOf("keywords", "", "", false, false).state, "read");
  assert.equal(markOf("keywords", "", "weld seam", false, false).state, "typed");
});

test("a duplicate DOI or ISBN names the record that holds it", () => {
  assert.deepEqual(
    refusalFrom("duplicate", "DOI 10.5555/thesis.1 already belongs to Thesis as thesis:S-0001"),
    {
      kind: "duplicate",
      field: "DOI",
      value: "10.5555/thesis.1",
      library: "Thesis",
      ref: "thesis:S-0001",
    },
  );
  assert.deepEqual(
    refusalFrom(
      "duplicate",
      "ISBN 9780555599999 already belongs to Review 2024 as review-2024:S-0077",
    ),
    {
      kind: "duplicate",
      field: "ISBN",
      value: "9780555599999",
      library: "Review 2024",
      ref: "review-2024:S-0077",
    },
  );
});

test("a held keyword names the keyword; a read-only library and anything else keep the server's words", () => {
  assert.deepEqual(
    refusalFrom(
      "duplicate_keyword",
      '"cohesive zone model" already exists in library thesis; a keyword is a declared label and cannot be attached to a second reference from here',
    ),
    { kind: "keyword", keyword: "cohesive zone model" },
  );
  assert.deepEqual(refusalFrom("read_only_library", "library x is read-only"), {
    kind: "read_only",
    message: "library x is read-only",
  });
  assert.deepEqual(refusalFrom("invalid_params", "year must be four digits"), {
    kind: "other",
    message: "year must be four digits",
  });
  assert.deepEqual(refusalFrom("duplicate", "something else"), {
    kind: "other",
    message: "something else",
  });
});

test("a held keyword is named as the person typed it, not as the server normalised it", () => {
  assert.equal(heldKeywordLabel("meshe", ["weld seam", "Meshes"]), "Meshes");
  assert.equal(
    heldKeywordLabel("cohesive zone model", ["cohesive zone model"]),
    "cohesive zone model",
  );
  assert.equal(heldKeywordLabel("meshe", ["weld seam"]), "meshe");
});
