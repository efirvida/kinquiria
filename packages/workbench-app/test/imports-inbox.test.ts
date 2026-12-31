import assert from "node:assert/strict";
import { test } from "node:test";
import {
  authorsText,
  documentMeta,
  documentTitle,
  duplicateOf,
  editsFrom,
  fileName,
  formValues,
  fromOf,
  inboxCounts,
  kindOf,
  promotedRef,
  provenanceOf,
  readyAtOnce,
  stateOf,
  typeOptions,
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

test("the counts follow the waiting rows: ready, to confirm and incomplete add up to waiting", () => {
  const rows = [
    row(),
    row({ id: "D-0002", outcome: "from_header", identifiedBy: undefined }),
    row({ id: "D-0003", state: "promoted" }),
    row({ id: "D-0004", outcome: "nothing", fields: {} }),
    row({ id: "D-0005", heldBy: { scheme: "doi", qualifiedRef: "thesis:S-0001" } }),
    row({ id: "D-0006", outcome: "nothing", typed: ["title"] }),
  ];
  assert.deepEqual(inboxCounts(rows), { waiting: 5, ready: 2, confirm: 1, incomplete: 2 });
});

test("all the ready ones go at once, except the ones a person took out of a library before", () => {
  const rows = [
    row(),
    row({ id: "D-0002", outcome: "nothing", fields: {} }),
    row({ id: "D-0003", excludedFrom: { libraryId: "thesis", sourceId: "S-0002" } }),
    row({ id: "D-0004", state: "promoted" }),
  ];
  assert.deepEqual(
    readyAtOnce(rows).map((document) => document.id),
    ["D-0001"],
  );
});

test("authors read as the mockup writes them: one, two, or the first with et al.", () => {
  assert.equal(authorsText(undefined), "");
  assert.equal(authorsText(["Lindqvist, A."]), "Lindqvist, A.");
  assert.equal(authorsText(["Adler, K.", "Brandt, M."]), "Adler, K. and Brandt, M.");
  assert.equal(authorsText(["Ruiz, J.", "Perez, A.", "Lee, K."]), "Ruiz, J. et al.");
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
  // The entry of a book has none, and it was read whole.
  assert.equal(
    documentMeta(
      row({
        format: "bibtex",
        entryKey: "smith2019",
        fields: { title: "Fatigue of joints", authors: ["Smith, J."], year: "2019" },
      }),
    ),
    "Smith, J. · 2019",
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

test("where a document is from is its file, and for a .bib entry its key too", () => {
  assert.equal(fromOf(row()), "papers/fatigue/ruiz2020-cohesive.pdf");
  assert.equal(
    fromOf(row({ format: "bibtex", source: "referencias.bib", entryKey: "brandt2016bond" })),
    "referencias.bib · brandt2016bond",
  );
  assert.equal(fileName("papers/fatigue/ruiz2020-cohesive.pdf"), "ruiz2020-cohesive.pdf");
});

test("the state of a document is a word and the reason for it", () => {
  const name = (id: string) => `library ${id}`;
  const said = (overrides?: Record<string, unknown>) => {
    const { label, why } = stateOf(row(overrides), name);
    return `${label}: ${why}`;
  };
  assert.equal(said(), "Ready: Found by DOI");
  assert.equal(said({ identifiedBy: undefined }), "Ready: Found in the sources");
  assert.equal(said({ outcome: "nothing", typed: ["title"] }), "Ready: Typed by you");
  assert.equal(
    said({ excludedFrom: { libraryId: "lab", sourceId: "S-0002" } }),
    "Ready: Excluded from library lab before",
  );
  assert.equal(
    said({ heldBy: { scheme: "doi", qualifiedRef: "lab:S-0001" } }),
    "Already in a library?: Same DOI in library lab",
  );
  assert.equal(said({ outcome: "from_header" }), "Incomplete: DOI not found in the sources");
  assert.equal(
    said({ outcome: "from_header", fields: { title: "A" } }),
    "Incomplete: Not found in the sources",
  );
  // Nobody asked a source about an entry of a .bib: it is complete or it lacks something.
  const entry = { format: "bibtex", outcome: "from_bib", identifiedBy: undefined };
  assert.equal(
    said({ ...entry, fields: { title: "A", authors: ["B, C."], year: "1932" } }),
    "Ready: Complete in its file",
  );
  assert.equal(said({ ...entry, fields: { title: "A" } }), "Incomplete: Its entry lacks something");
  assert.equal(said({ outcome: "nothing", fields: {} }), "Incomplete: Nothing could be read");
});

test("a document's kind comes from its entry type, in the Bibliometrics labels; a missing type is Unknown", () => {
  assert.equal(kindOf("article"), "Journal article");
  assert.equal(kindOf("incollection"), "Book chapter");
  assert.equal(kindOf(undefined), "Unknown");
  assert.equal(kindOf("document"), "Unknown");
  assert.equal(
    typeOptions()
      .map((option) => option.label)
      .join("|"),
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
