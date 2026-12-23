import assert from "node:assert/strict";
import { test } from "node:test";
import { formatNote, parseNote } from "@kinquiria/core";
import {
  ANNOTATION_COLORS,
  type AnnotationRecord,
  annotationToNote,
  buildAnchor,
  cleanTags,
  DEFAULT_ANNOTATION_COLOR,
  formatAnnotation,
  isAnnotationColor,
  MAX_TAGS,
  noteToAnnotation,
  parseAnnotation,
  quoteOf,
  REANCHOR_MAX_PAGE_SHIFT,
  readAnchor,
  readTagsField,
  reanchor,
  slugOf,
  tagKey,
  tagsProblem,
} from "./annotations.js";

const A = `sha256:${"a".repeat(64)}`;
const B = `sha256:${"b".repeat(64)}`;
const PAGE = "Under spectrum B the mean life to failure of adhesive T1 was 231 400 cycles.";

const anchor = buildAnchor({
  asset: A,
  page: 3,
  rects: [
    [10, 20, 100, 12],
    [10, 34, 60, 12],
  ],
  quote: { pageText: PAGE, start: 19, end: 49 },
});
const record: AnnotationRecord = {
  id: "R-0a1b2c3d",
  kind: "note",
  author: "person",
  created: "2026-11-02T10:00:00.000Z",
  updated: "2026-11-02T10:00:00.000Z",
  ref: "thesis:S-0001",
  anchor,
  text: "Holds only for spectrum B.",
  actor: { id: "human:ada" },
  project: "fatigue-thesis",
};

test("an anchor carries the page fragment with the union rectangle, and the quote with its context", () => {
  assert.equal(anchor.selectors[0]?.type, "FragmentSelector");
  assert.deepEqual(
    anchor.selectors[0] && "value" in anchor.selectors[0] && anchor.selectors[0].value,
    "page=3&viewrect=10,20,100,26",
  );
  const quote = quoteOf(anchor);
  assert.equal(quote?.exact, PAGE.slice(19, 49));
  assert.equal(quote?.prefix, PAGE.slice(0, 19));
  assert.equal(quote?.suffix, PAGE.slice(49, 81));
});

test("a region with no text has the fragment and no quote", () => {
  const region = buildAnchor({ asset: A, page: 1, rects: [[0, 0, 5, 5]] });
  assert.equal(region.selectors.length, 1);
  assert.equal(quoteOf(region), undefined);
});

test("a note file is written in core's format, parses with core's parseNote and round-trips", () => {
  const text = formatAnnotation(record);
  assert.match(text, /^---\nid: R-0a1b2c3d\ntype: source-passage\n/);
  assert.doesNotMatch(text, /^>/m);
  const parsed = parseNote(text);
  assert.ok("note" in parsed, JSON.stringify(parsed));
  assert.equal(parsed.note.body, "Holds only for spectrum B.");
  assert.equal(formatNote(parsed.note), text);
  assert.deepEqual(parseAnnotation(text), record);
});

test("the mapping: author to origin, ref to target.source, anchor to locator and rects, kind and colour to view", () => {
  const full: AnnotationRecord = { ...record, color: "pink", tags: ["a", "b"], author: "agent" };
  const { reference, body } = annotationToNote(full);
  assert.equal(body, full.text);
  assert.deepEqual(reference.origin, {
    by: "agent",
    actor: { id: "human:ada" },
    project: "fatigue-thesis",
    from: "pdf",
  });
  assert.deepEqual(reference.view, { mark: "note", color: "pink" });
  assert.deepEqual(reference.tags, ["a", "b"]);
  assert.equal(reference.type, "source-passage");
  if (reference.type !== "source-passage") return;
  assert.deepEqual(reference.anchor.target, { source: "thesis:S-0001" });
  assert.equal(reference.anchor.locator.assetId, A);
  assert.deepEqual(reference.anchor.locator.selectors, anchor.selectors);
  assert.deepEqual(reference.anchor.rects, anchor.rects);
  assert.deepEqual(noteToAnnotation(annotationToNote(full)), full);
});

test("the PdfAnchor survives the conversion exactly, and the page is in the fragment", () => {
  const back = noteToAnnotation(annotationToNote(record));
  assert.deepEqual(back?.anchor, anchor);
  // A record whose fragment lacks the page (hand-built) gets `page=N` in front, and reads back with that page.
  const bare: AnnotationRecord = {
    ...record,
    anchor: {
      ...anchor,
      page: 7,
      selectors: anchor.selectors.filter((s) => s.type === "TextQuoteSelector"),
    },
  };
  const note = annotationToNote(bare);
  assert.equal(
    note.reference.type === "source-passage" &&
      note.reference.anchor.locator.selectors[0]?.type === "FragmentSelector" &&
      note.reference.anchor.locator.selectors[0].value,
    "page=7",
  );
  assert.equal(noteToAnnotation(note)?.anchor.page, 7);
});

test("a record with no one answering for it is never written (ADR-0063)", () => {
  const { actor: _a, project: _p, ...bare } = record;
  assert.throws(() => formatAnnotation(bare), /has no actor or project/);
});

test("a highlight has an empty body, a project file is kept by path", () => {
  const highlight: AnnotationRecord = { ...record, kind: "highlight", text: "" };
  const { ref: _ref, ...noRef } = highlight;
  const onFile = { ...noRef, file: "papers/x y.pdf" };
  assert.deepEqual(parseAnnotation(formatAnnotation(onFile)), onFile);
});

test("a multi-line body survives, and so does a body that starts with a heading", () => {
  const body = "# Check\n\nsecond paragraph with [[C-004]]";
  assert.equal(parseAnnotation(formatAnnotation({ ...record, text: body }))?.text, body);
});

test("text that is not an annotation, or has a broken anchor, is not one", () => {
  assert.equal(parseAnnotation("# a plain note"), undefined);
  assert.equal(parseAnnotation("---\ntags: [a]\n---\nbody"), undefined);
  // A file in the format before ADR-0063 is not an annotation any more.
  assert.equal(
    parseAnnotation(
      `---\nid: A-1a2b3c4d\nkind: note\nauthor: person\ncreated: 2026-11-02T10:00:00.000Z\nanchor: ${JSON.stringify(anchor)}\n---\n`,
    ),
    undefined,
  );
  assert.equal(parseAnnotation("---\nid: R-0a1b2c3d\ntype: note\ncreated: nope\n---\n"), undefined);
  // A note of core's model that is not on a PDF passage is not an annotation.
  assert.equal(
    parseAnnotation(
      formatNote({
        reference: {
          id: "R-0a1b2c3d",
          type: "note",
          created: "2026-11-02T10:00:00.000Z",
          origin: { by: "person", actor: { id: "human:ada" }, project: "p", from: "notebook" },
          anchor: {},
        },
        body: "free",
      }),
    ),
    undefined,
  );
  assert.equal(parseAnnotation(formatAnnotation(record).replace(A, "sha256:short")), undefined);
  assert.equal(readAnchor({ asset: A, page: 0, selectors: [], rects: [] }), undefined);
  assert.equal(readAnchor({ asset: A, page: 1, selectors: [{ type: "X" }], rects: [] }), undefined);
});

test("the same asset stays anchored; a new asset finds the quote on its page, elsewhere, or not at all", () => {
  const pages: Record<number, string> = { 1: "intro", 2: "x", 3: PAGE, 4: "end" };
  const text = (p: number) => pages[p];
  assert.deepEqual(reanchor(anchor, A, text, 4), { state: "anchored", page: 3 });
  assert.deepEqual(reanchor(anchor, B, text, 4), { state: "moved", page: 3, samePage: true });
  const shifted: Record<number, string> = {
    1: "new",
    2: "intro",
    3: "x",
    4: PAGE.toUpperCase().toLowerCase(),
  };
  assert.deepEqual(
    reanchor(anchor, B, (p) => shifted[p], 4),
    { state: "moved", page: 4, samePage: false },
  );
  assert.deepEqual(
    reanchor(anchor, B, () => "nothing like it", 4),
    { state: "unresolved" },
  );
  const region = buildAnchor({ asset: A, page: 1, rects: [[0, 0, 5, 5]] });
  assert.deepEqual(reanchor(region, B, text, 4), { state: "unresolved" });
});

test("whitespace differences between revisions do not hide a quote", () => {
  const text = (p: number) => (p === 3 ? PAGE.replace(/ /g, "  \n") : undefined);
  assert.deepEqual(reanchor(anchor, B, text, 3), { state: "moved", page: 3, samePage: true });
});

test("a quote found more than once, or far from its old page, needs review and is never moved (ADR-0006, ADR-0056 amendment)", () => {
  assert.equal(REANCHOR_MAX_PAGE_SHIFT, 3);
  const at = (pages: Record<number, string>) => (p: number) => pages[p];
  // twice on its own page: nothing chooses between the two
  assert.deepEqual(reanchor(anchor, B, at({ 3: `${PAGE} and again ${PAGE}` }), 4), {
    state: "needs-review",
    page: 3,
    reason: "found-more-than-once",
    matches: 2,
  });
  // once on its own page and once on another: still more than once, the nearer is offered
  assert.deepEqual(reanchor(anchor, B, at({ 3: PAGE, 4: PAGE }), 4), {
    state: "needs-review",
    page: 3,
    reason: "found-more-than-once",
    matches: 2,
  });
  // once, but more than the limit away from page 3
  assert.deepEqual(reanchor(anchor, B, at({ [3 + REANCHOR_MAX_PAGE_SHIFT + 1]: PAGE }), 10), {
    state: "needs-review",
    page: 3 + REANCHOR_MAX_PAGE_SHIFT + 1,
    reason: "far-from-old-position",
    matches: 1,
  });
  // once, exactly at the limit: moved, as before
  assert.deepEqual(reanchor(anchor, B, at({ [3 + REANCHOR_MAX_PAGE_SHIFT]: PAGE }), 10), {
    state: "moved",
    page: 3 + REANCHOR_MAX_PAGE_SHIFT,
    samePage: false,
  });
  // a count that crosses the same page twice still goes by the quote, whatever the whitespace
  assert.equal(
    reanchor(anchor, B, at({ 3: `${PAGE}\n\n${PAGE.replace(/ /g, "  ")}` }), 4).state,
    "needs-review",
  );
});

test("slugs are short file-name stems", () => {
  assert.equal(
    slugOf("Okonkwo 2019 — A stiffness-degradation model"),
    "okonkwo-2019-a-stiffness-degradation-mod",
  );
  assert.equal(slugOf("???"), "pdf");
});

test("a highlight's colour is one of five names, kept in the note's view, and absent when it is the default", () => {
  assert.deepEqual([...ANNOTATION_COLORS], ["yellow", "green", "blue", "pink", "orange"]);
  assert.equal(DEFAULT_ANNOTATION_COLOR, "yellow");
  for (const color of ANNOTATION_COLORS) {
    const coloured: AnnotationRecord = { ...record, color };
    const text = formatAnnotation(coloured);
    assert.match(text, new RegExp(`\\nview: \\{"color":"${color}","mark":"note"\\}\\n`));
    assert.deepEqual(parseAnnotation(text), coloured);
  }
  // No colour: nothing is written, and a file written before colours existed still reads, with none.
  assert.doesNotMatch(formatAnnotation(record), /"color"/);
  assert.equal(parseAnnotation(formatAnnotation(record))?.color, undefined);
  // A colour that is not one of the five is not read back as one.
  const invalid = formatAnnotation({ ...record, color: "green" }).replace(
    '"color":"green"',
    '"color":"chartreuse"',
  );
  assert.equal(parseAnnotation(invalid)?.color, undefined);
  assert.equal(isAnnotationColor("magenta"), false);
  assert.equal(isAnnotationColor("pink"), true);
});

test("tags round-trip as written, including a colon, quotes and an en dash", () => {
  const tags = ["S–N curve", 'the "knee": 10^6', "fatigue"];
  const text = formatAnnotation({ ...record, tags });
  assert.match(text, /\ntags: \[/);
  assert.deepEqual(parseAnnotation(text)?.tags, tags);
  assert.deepEqual(parseAnnotation(text), { ...record, tags });
});

test("a file without tags parses as before, and an empty list writes no line", () => {
  assert.equal(parseAnnotation(formatAnnotation(record))?.tags, undefined);
  assert.doesNotMatch(formatAnnotation({ ...record, tags: ["  ", ""] }), /tags:/);
});

test("tags are trimmed, de-duplicated by normal form and capped; a plural is not folded", () => {
  assert.deepEqual(cleanTags([" S-N curve ", "s–n  CURVE", "", "S N curve", "curves", "curve"]), [
    "S-N curve",
    "curves",
    "curve",
  ]);
  assert.equal(tagKey("S–N curve"), tagKey("s-n Curve"));
  assert.equal(cleanTags(Array.from({ length: 30 }, (_, i) => `t${i}`)).length, MAX_TAGS);
  assert.equal(tagsProblem(Array.from({ length: 30 }, (_, i) => `t${i}`)), "at most 20 tags");
  assert.match(tagsProblem(["x".repeat(61)]) ?? "", /60 characters/);
  assert.equal(tagsProblem(["a", "A", " "]), undefined);
});

test("a block list of tags in hand-edited front matter is read", () => {
  assert.deepEqual(readTagsField('id: A\ntags:\n  - fatigue\n  - "S–N curve"\nkind: note'), [
    "fatigue",
    "S–N curve",
  ]);
});
