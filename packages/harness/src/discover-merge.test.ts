import assert from "node:assert/strict";
import { test } from "node:test";
import type { IngestedFields } from "@kinquiria/library";
import { mergeFields, mergeFieldsWithConflicts } from "./discover-merge.js";

const arrays = [
  "keywords",
  "subjects",
  "fieldsOfStudy",
  "funders",
  "morePdfUrls",
  "referenceDois",
  "citedByDois",
] as const;
const scalars = [
  "title",
  "year",
  "container",
  "doi",
  "arxiv",
  "isbn",
  "url",
  "volume",
  "pages",
  "publisher",
  "entryType",
  "providerId",
  "language",
  "issn",
  "sourceType",
  "pdfUrl",
  "comments",
  "orcid",
] as const;

test("mergeFields fills scalar gaps, keeps first declarations, and never invents missing values", () => {
  assert.deepEqual(mergeFields({}, {}), {});
  for (const field of scalars) {
    assert.equal(mergeFields({ [field]: "  " }, { [field]: "second" })[field], "second");
    assert.equal(mergeFields({ [field]: "first" }, { [field]: "second" })[field], "first");
  }
  assert.equal(mergeFields({ pageCount: 0 }, { pageCount: 20 }).pageCount, 0);
});

test("mergeFields unions every descriptor list case-insensitively in first-seen order", () => {
  for (const field of arrays) {
    assert.deepEqual(
      mergeFields({ [field]: ["Alpha", "Beta"] }, { [field]: ["ALPHA", "Gamma"] })[field],
      ["Alpha", "Beta", "Gamma"],
    );
  }
});

test("mergeFields aligns author details by normalized name, not provider index", () => {
  const merged = mergeFields(
    {
      authors: ["Ada Lovelace"],
      authorDetails: [{ orcid: "ada", affiliations: [{ name: "Lab", ror: "lab" }] }],
    },
    {
      authors: ["Alan Turing", "ADA  LOVELACE"],
      authorDetails: [
        { orcid: "alan" },
        { affiliations: [{ name: "lab", country: "GB" }, { name: "College" }] },
      ],
    },
  );
  assert.deepEqual(merged.authors, ["Alan Turing", "ADA  LOVELACE"]);
  assert.deepEqual(merged.authorDetails, [
    { orcid: "alan" },
    {
      orcid: "ada",
      affiliations: [{ name: "Lab", ror: "lab", country: "GB" }, { name: "College" }],
    },
  ]);
  assert.deepEqual(mergeFields(merged, merged), merged);
});

test("mergeFields properties: idempotence and commutative sets, longest abstract and citation max", () => {
  const samples: IngestedFields[] = [
    {},
    { abstract: "short", citations: 0, retracted: false, openAccess: false },
    { abstract: "a longer abstract", citations: 42, retracted: true, openAccess: true },
    { abstract: "equal", citations: 5 },
  ];
  for (const a of samples)
    for (const b of samples) {
      const ab = mergeFields(a, b);
      const ba = mergeFields(b, a);
      assert.deepEqual(mergeFields(ab, ab), ab);
      assert.equal(ab.abstract, ba.abstract);
      assert.equal(ab.citations, ba.citations);
      assert.equal(ab.retracted, ba.retracted);
      assert.equal(ab.openAccess, ba.openAccess);
      if (a.retracted || b.retracted) assert.equal(ab.retracted, true);
      for (const field of arrays) {
        const left = { ...a, [field]: ["Alpha", "Beta"] };
        const right = { ...b, [field]: ["ALPHA", "Gamma"] };
        const set = (f: IngestedFields) =>
          [...new Set(f[field]?.map((v) => v.toLowerCase()))].sort();
        assert.deepEqual(set(mergeFields(left, right)), set(mergeFields(right, left)));
      }
    }
});

test("mergeFieldsWithConflicts lists disagreeing openAccess/retracted and keeps retracted from any provider", () => {
  const { fields, conflicts } = mergeFieldsWithConflicts(
    { openAccess: true, retracted: false },
    { openAccess: false, retracted: true },
  );
  assert.equal(fields.retracted, true);
  assert.deepEqual(conflicts, [
    { field: "openAccess", values: [true, false] },
    { field: "retracted", values: [false, true] },
  ]);
  assert.deepEqual(
    mergeFieldsWithConflicts({ openAccess: true }, { openAccess: true }).conflicts,
    [],
  );
  assert.deepEqual(mergeFieldsWithConflicts({ openAccess: true }, {}).conflicts, []);
});

test("a conflict records which provider said what, optional and additive", () => {
  const { conflicts } = mergeFieldsWithConflicts(
    { openAccess: true, retracted: false },
    { openAccess: false, retracted: true },
    { a: "openalex", b: "crossref" },
  );
  assert.deepEqual(conflicts.find((c) => c.field === "retracted")?.said, [
    { provider: "openalex", value: false },
    { provider: "crossref", value: true },
  ]);
  assert.deepEqual(conflicts.find((c) => c.field === "openAccess")?.values, [true, false]);
  assert.equal(
    mergeFieldsWithConflicts({ openAccess: true }, { openAccess: false }).conflicts[0]?.said,
    undefined,
  );
});
