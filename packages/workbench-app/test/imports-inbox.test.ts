import assert from "node:assert/strict";
import { test } from "node:test";
import {
  authorsText,
  documentMeta,
  documentTitle,
  duplicateOf,
  editsFrom,
  formValues,
  inboxCounts,
  kindOf,
  outcomeOf,
  promotedRef,
  provenanceOf,
  sourceCell,
  TYPE_OPTIONS,
  whenOf,
} from "../src/renderer/views/library/library-import.ts";

/** One row as imports.list returns it (the fields the screen reads). */
const row = (overrides: Record<string, unknown> = {}) =>
  ({
    id: "D-0001",
    state: "waiting",
    format: "pdf",
    source: "papers/fatigue/ruiz2020-cohesive.pdf",
    libraryId: "thesis",
    importedAt: "2026-10-25T10:12:00.000Z",
    outcome: "identified",
    identifiedBy: { scheme: "doi", value: "10.5555/ijf.2020.014" },
    fields: {
      title: "Cohesive-zone calibration under spectrum loading in joints",
      authors: ["Ruiz, J.", "Perez, A.", "Lee, K."],
      year: "2020",
      container: "Int. J. Fatigue",
      doi: "10.5555/ijf.2020.014",
      entryType: "article",
    },
    typed: [],
    problems: [],
    ...overrides,
  }) as never;

test("the counts follow the waiting rows: identified and not identified add up to waiting", () => {
  const rows = [
    row(),
    row({ id: "D-0002", outcome: "from_header", identifiedBy: undefined }),
    row({ id: "D-0003", state: "promoted", outcome: "identified" }),
    row({ id: "D-0004", outcome: "nothing", fields: {} }),
  ];
  assert.deepEqual(inboxCounts(rows), { waiting: 3, identified: 1, unidentified: 2 });
});

test("authors read as the mockup writes them: one, two, or the first with et al.", () => {
  assert.equal(authorsText(undefined), "");
  assert.equal(authorsText(["Lindqvist, A."]), "Lindqvist, A.");
  assert.equal(authorsText(["Adler, K.", "Brandt, M."]), "Adler, K. and Brandt, M.");
  assert.equal(authorsText(["Ruiz, J.", "Perez, A.", "Lee, K."]), "Ruiz, J. et al.");
});

test("the time reads as year-month-day hour:minute in UTC, so every reader sees the same line", () => {
  assert.equal(whenOf("2026-10-25T10:12:00.000Z"), "2026-10-25 10:12");
});

test("a document with a title reads its authors, year and venue; a missing venue is said", () => {
  assert.equal(documentTitle(row()), "Cohesive-zone calibration under spectrum loading in joints");
  assert.equal(documentMeta(row()), "Ruiz, J. et al. · 2020 · Int. J. Fatigue");
  assert.equal(
    documentMeta(
      row({ fields: { title: "Fatigue behaviour", authors: ["Smith, J."], year: "2019" } }),
    ),
    "Smith, J. · 2019 · venue not read",
  );
  assert.equal(
    documentMeta(row({ fields: { title: "Fatigue model draft, version 3" } })),
    "Title only: no author, year or venue read",
  );
});

test("a file with nothing read keeps its name and says that no title or DOI could be read", () => {
  const scan = row({
    source: "scans/scan-0042.pdf",
    outcome: "nothing",
    fields: {},
    identifiedBy: undefined,
  });
  assert.equal(documentTitle(scan), "scan-0042.pdf");
  assert.equal(documentMeta(scan), "No title or DOI could be read from the file.");
});

test("the source cell names the file, or the .bib file and entry, and when it was imported", () => {
  assert.deepEqual(sourceCell(row()), {
    title: "papers/fatigue/ruiz2020-cohesive.pdf",
    meta: "Imported 2026-10-25 10:12",
  });
  assert.deepEqual(
    sourceCell(
      row({
        format: "bibtex",
        source: "referencias.bib",
        entryKey: "brandt2016bond",
        importedAt: "2026-10-26T09:02:00.000Z",
      }),
    ),
    { title: "referencias.bib", meta: "Entry brandt2016bond · imported 2026-10-26 09:02" },
  );
});

test("the outcome is said in the mockup's words, with what was found and by which identifier", () => {
  assert.deepEqual(outcomeOf(row()), {
    label: "Identified",
    icon: "check-circle",
    on: true,
    detail: { lead: "Found by DOI", code: "10.5555/ijf.2020.014" },
  });
  assert.deepEqual(
    outcomeOf(
      row({
        outcome: "from_header",
        identifiedBy: { scheme: "doi", value: "10.5555/misc.2019.501" },
      }),
    ),
    {
      label: "From PDF header",
      icon: "file-text",
      on: true,
      detail: { lead: "DOI", code: "10.5555/misc.2019.501", tail: "in the text, not resolved" },
    },
  );
  assert.equal(
    outcomeOf(row({ outcome: "from_bib", identifiedBy: undefined })).label,
    "From the .bib entry",
  );
  assert.deepEqual(outcomeOf(row({ outcome: "nothing", identifiedBy: undefined })), {
    label: "Nothing could be read",
    icon: "file",
    on: false,
    detail: { lead: "The source keeps the file and its name." },
  });
});

test("a document's kind comes from its entry type, in the Bibliometrics labels; a missing type is Unknown", () => {
  assert.equal(kindOf("article"), "Journal article");
  assert.equal(kindOf("incollection"), "Book chapter");
  assert.equal(kindOf(undefined), "Unknown");
  assert.equal(
    TYPE_OPTIONS.map((option) => option.label).join("|"),
    "Journal article|Book|Book chapter|Preprint|Conference paper|Report|Unknown",
  );
});

test("each field says where it came from: the file, the record found, the .bib entry, typed by you, or not read", () => {
  const pdf = row();
  assert.deepEqual(
    provenanceOf(row({ outcome: "from_header", identifiedBy: undefined }), "title", "same", "same"),
    {
      state: "read",
      label: "From the file",
    },
  );
  assert.deepEqual(provenanceOf(pdf, "title", "same", "same"), {
    state: "read",
    label: "From the record found",
  });
  assert.deepEqual(
    provenanceOf(row({ outcome: "identified", format: "bibtex" }), "year", "2020", "2020"),
    {
      state: "read",
      label: "From the record found",
    },
  );
  assert.deepEqual(
    provenanceOf(
      row({ format: "bibtex", outcome: "from_bib", identifiedBy: undefined }),
      "year",
      "2009",
      "2009",
    ),
    {
      state: "read",
      label: "From the .bib entry",
    },
  );
  assert.deepEqual(provenanceOf(pdf, "isbn", "", ""), { state: "none", label: "Not read" });
  assert.deepEqual(provenanceOf(pdf, "year", "2021", "2020"), {
    state: "typed",
    label: "Typed by you",
  });
  assert.deepEqual(provenanceOf(row({ typed: ["year"] }), "year", "2022", "2022"), {
    state: "typed",
    label: "Typed by you",
  });
});

test("only the fields that changed are sent, with lists split as typed and an empty field cleared", () => {
  const initial = formValues(row());
  assert.deepEqual(editsFrom(initial, initial), {});
  assert.deepEqual(
    editsFrom(initial, { ...initial, year: "2022", authors: "Ruiz, J.; Perez, A." }),
    {
      year: "2022",
      authors: ["Ruiz, J.", "Perez, A."],
    },
  );
  assert.deepEqual(editsFrom(initial, { ...initial, abstract: "" }), {});
  assert.deepEqual(editsFrom(initial, { ...initial, keywords: "fatigue, C++", type: "book" }), {
    keywords: ["fatigue", "C++"],
    entryType: "book",
  });
});

test("a promoted row's reference is the library and the source, and a refusal names the record already held", () => {
  assert.equal(promotedRef("thesis", "S-0001"), "thesis:S-0001");
  assert.deepEqual(duplicateOf("D-0003 is already in thesis as S-0001"), {
    libraryId: "thesis",
    sourceId: "S-0001",
  });
  assert.equal(duplicateOf("library lab-shared is read-only"), undefined);
});
