import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ANNOTATION_COLORS,
  type AnnotationRecord,
  buildAnchor,
  cleanTags,
  DEFAULT_ANNOTATION_COLOR,
  formatAnnotation,
  isAnnotationColor,
  MAX_TAGS,
  parseAnnotation,
  quoteOf,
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
  id: "A-1",
  kind: "note",
  author: "person",
  created: "2026-11-02T10:00:00.000Z",
  updated: "2026-11-02T10:00:00.000Z",
  ref: "thesis:S-0001",
  anchor,
  text: "Holds only for spectrum B.",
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

test("a note file round-trips, and the quote block is not read back as the body", () => {
  const text = formatAnnotation(record);
  assert.match(text, /^---\nid: A-1\nkind: note\n/);
  assert.match(text, /\n> .*mean life/);
  assert.deepEqual(parseAnnotation(text), record);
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
  assert.equal(parseAnnotation("---\nid: A-1\nkind: note\nanchor: {nope\n---\n"), undefined);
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

test("slugs are short file-name stems", () => {
  assert.equal(
    slugOf("Okonkwo 2019 — A stiffness-degradation model"),
    "okonkwo-2019-a-stiffness-degradation-mod",
  );
  assert.equal(slugOf("???"), "pdf");
});

test("a highlight's colour is one of five names, kept in the front matter, and absent when it is the default", () => {
  assert.deepEqual([...ANNOTATION_COLORS], ["yellow", "green", "blue", "pink", "orange"]);
  assert.equal(DEFAULT_ANNOTATION_COLOR, "yellow");
  for (const color of ANNOTATION_COLORS) {
    const coloured: AnnotationRecord = { ...record, color };
    const text = formatAnnotation(coloured);
    assert.match(text, new RegExp(`\\ncolor: ${color}\\n`));
    assert.deepEqual(parseAnnotation(text), coloured);
  }
  // No colour: nothing is written, and a file written before colours existed still reads, with none.
  assert.doesNotMatch(formatAnnotation(record), /color:/);
  assert.equal(parseAnnotation(formatAnnotation(record))?.color, undefined);
  // A colour that is not one of the five is not read back as one.
  const invalid = formatAnnotation({ ...record, color: "green" }).replace(
    "color: green",
    "color: chartreuse",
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
