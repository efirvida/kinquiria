import assert from "node:assert/strict";
import { test } from "node:test";
import {
  confirmCopy,
  dependantsLines,
  excludedNotice,
  inboxReaderTarget,
  refusalText,
} from "../src/renderer/views/library/library-remove.ts";

const none = { claims: [], artifacts: [], questions: [], evidenceLinks: [], notes: [] };

test("an exclusion with nothing resting on it says only where the reference went", () => {
  assert.deepEqual(dependantsLines(none), []);
  assert.deepEqual(excludedNotice(none), {
    text: "Excluded. It is waiting in Documents to review.",
    lines: [],
  });
});

test("an exclusion lists what rests on the reference, one line per kind", () => {
  const dependants = {
    claims: ["C-004", "C-011"],
    artifacts: [],
    questions: ["Q-1"],
    evidenceLinks: ["EL-0001"],
    notes: [
      { id: "N-1", notePath: "notes/a.md" },
      { id: "N-2", notePath: "notes/b.md" },
    ],
  };
  assert.deepEqual(dependantsLines(dependants), [
    "Claims: C-004, C-011",
    "Questions: Q-1",
    "Evidence links: EL-0001",
    "Notes: 2",
  ]);
  assert.equal(excludedNotice(dependants).heading, "These rest on it and stay as they are:");
});

test("deleting names the reference, the library, what goes and what stays", () => {
  const copy = confirmCopy({ act: "delete", title: "A stiffness model", libraryName: "Thesis" });
  assert.equal(copy.heading, "Delete this reference?");
  assert.equal(copy.name, "A stiffness model");
  assert.equal(copy.tail, " from Thesis?");
  assert.match(copy.goes, /PDF copy is removed/);
  assert.match(copy.stays, /notes and annotations stay in the project/);
  assert.equal(copy.confirm, "Delete");
});

test("discarding says the PDF copy goes for a PDF, and the .bib file is untouched for an entry", () => {
  const pdf = confirmCopy({ act: "discard", title: "Scan 42", hasPdf: true });
  assert.match(pdf.goes, /PDF copy kept for it is removed/);
  const entry = confirmCopy({ act: "discard", title: "Sato 2015", hasPdf: false });
  assert.match(entry.goes, /\.bib file is not changed/);
  assert.equal(entry.confirm, "Discard");
});

test("discarding an excluded document says it is deleted from the library too", () => {
  const copy = confirmCopy({ act: "discard", title: "Tanaka", excludedFrom: "Thesis" });
  assert.match(copy.goes, /excluded from Thesis, so it is deleted from there too/);
});

test("a refusal because claims rest on the reference says what to do", () => {
  const text = refusalText(
    "delete",
    "has_dependants",
    "Claims or evidence rest on it: C-004 and EL-0001",
  );
  assert.equal(
    text,
    "Not deleted. Claims or evidence rest on it: C-004 and EL-0001. Retract it in the ledger and settle them first, or exclude it instead.",
  );
  assert.equal(
    refusalText("exclude", "read_only_library", "that library is read-only."),
    "Not excluded. that library is read-only.",
  );
  assert.equal(
    refusalText("restore", "duplicate", "DOI 10.1/x belongs to thesis:S-0002"),
    "Not restored. DOI 10.1/x belongs to thesis:S-0002.",
  );
});

test("only a document holding a PDF opens the reader, on its stored copy", () => {
  assert.deepEqual(inboxReaderTarget({ id: "D-0007", format: "pdf" }), { path: "inbox:D-0007" });
  assert.equal(inboxReaderTarget({ id: "D-0008", format: "bibtex" }), undefined);
});
