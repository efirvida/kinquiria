import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { suggestNoteTags } from "@kinquiria/harness";
import { buildAnchor, formatAnnotation } from "@kinquiria/library";
import { noteMarkdown } from "./notebook-notes.js";
import { createNoteTagsService } from "./notes-tags.js";
import { type Harness, importBibliography, withHarness } from "./test-support.js";

const item = (kind: "keyword" | "term" | "theme", id: string, label: string, resolved = true) => ({
  libraryId: "thesis",
  kind,
  id,
  label,
  resolved,
  addedBy: "person" as const,
  ts: "",
  legacy: false,
  inProject: { selected: true, cited: [] },
});

test("the suggestions are the tags in use and the selected vocabulary, counted, capped and offline", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-note-tags-"));
  try {
    await mkdir(layoutPath(dir, "notes", "sub"), { recursive: true });
    await writeFile(
      layoutPath(dir, "notes", "a.md"),
      '---\nid: A\ntags: ["S–N curve", "fatigue"]\n---\nbody\n',
    );
    await writeFile(
      layoutPath(dir, "notes", "sub", "b.md"),
      "---\ntitle: b\ntags:\n  - s-n curve\n  - creep\n---\n",
    );
    await writeFile(layoutPath(dir, "notes", "c.md"), "# no front matter\n");
    const service = createNoteTagsService({
      projectDir: dir,
      themes: () => [
        { id: "T-2", label: "Fatigue", includes: [] },
        { id: "T-1", label: "Adhesives", includes: ["bond line"] },
        { id: "T-9", label: "adhesives", includes: ["bond line", "interface failure"] },
      ],
      selection: () =>
        ({
          items: [
            item("keyword", "fatigue", "fatigue"),
            item("term", "C-0001", "Crack growth"),
            item("theme", "T-1", "Adhesives"),
            item("keyword", "gone", "Unresolved", false),
          ],
          cited: [],
          counts: {},
          legacy: { unresolved: [] },
        }) as never,
    });
    assert.deepEqual(await service.suggestions(), {
      used: [
        { label: "S–N curve", count: 2 },
        { label: "creep", count: 1 },
        { label: "fatigue", count: 1 },
      ],
      keywords: [
        { label: "fatigue", count: 1, exact: false },
        { label: "Crack growth", count: 0, exact: true },
      ],
      themes: [
        { id: "T-1", label: "Adhesives", includes: ["bond line", "interface failure"] },
        { id: "T-2", label: "Fatigue", includes: [] },
      ],
      bound: [],
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a project with no notes has empty suggestions", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-note-tags-"));
  try {
    const service = createNoteTagsService({
      projectDir: dir,
      selection: () => ({ items: [] }) as never,
      themes: () => [],
    });
    assert.deepEqual(await service.suggestions(), {
      used: [],
      keywords: [],
      themes: [],
      bound: [],
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the tags of notes in core's format (an annotation and a notebook note) are counted with a plain note's", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wb-note-tags-new-"));
  try {
    await mkdir(layoutPath(dir, "notes"), { recursive: true });
    const annotation = formatAnnotation({
      actor: { id: "human:ana" },
      project: "p",
      id: "R-0a1b2c3d",
      kind: "note",
      author: "person",
      created: "2026-11-04T10:00:00.000Z",
      updated: "2026-11-04T10:00:00.000Z",
      ref: "thesis:S-0001",
      anchor: buildAnchor({ asset: `sha256:${"a".repeat(64)}`, page: 1, rects: [[1, 2, 3, 4]] }),
      text: "words",
      tags: ["S–N curve", "a: b"],
    });
    await writeFile(layoutPath(dir, "notes", "pdf.md"), annotation);
    await writeFile(
      layoutPath(dir, "notes", "nb.md"),
      noteMarkdown({
        title: "T",
        text: "",
        tags: ["fatigue", "s-n curve"],
        now: new Date("2026-11-04T12:00:00Z"),
        origin: { actor: { id: "human:ana" }, project: "p" },
      }),
    );
    await writeFile(layoutPath(dir, "notes", "plain.md"), '---\ntags: ["fatigue"]\n---\n');
    const service = createNoteTagsService({
      projectDir: dir,
      themes: () => [],
      selection: () => ({ items: [], cited: [], counts: {}, legacy: { unresolved: [] } }) as never,
    });
    assert.deepEqual((await service.suggestions()).used, [
      { label: "fatigue", count: 2 },
      { label: "s-n curve", count: 2 }, // files are read in name order: nb.md first
      { label: "a: b", count: 1 },
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/** A library with the keywords "fatigue" and "sn curve", the term "S–N curve" and the theme "Joints"; the first is selected with the term. */
async function vocabulary({ call, fixture }: Harness): Promise<string> {
  await writeFile(
    join(fixture.projectDir, "th.bib"),
    "@article{a1,\n  title={Scarf joints},\n  author={Researcher, Example},\n  year={2021},\n  doi={10.5555/th.1},\n  keywords={Fatigue; sn curve; stress life}\n}\n",
  );
  await importBibliography(call, "th.bib", "thesis");
  const { conceptId } = await call("vocabulary.concept.bind", {
    forms: ["sn curve", "stress life"],
    preferredLabel: "S–N curve",
    libraryId: "thesis",
  });
  await call("taxonomy.theme.save", {
    theme: { label: "Joints", definition: "Bonded joints." },
    libraryId: "thesis",
  });
  await call("keywords.selection.add", {
    items: [
      { libraryId: "thesis", kind: "keyword", id: "fatigue" },
      { libraryId: "thesis", kind: "term", id: conceptId },
    ],
  });
  return conceptId;
}

const make = async (h: Harness, title: string, tags: string[]) => {
  const { path } = await h.call("notes.create", { title, tags });
  return { path, text: () => readFile(join(h.fixture.projectDir, path), "utf8") };
};

test("only a tag that is exactly an item of the vocabulary is written by its id; its words stay when the vocabulary changes", () =>
  withHarness(async (h) => {
    const term = await vocabulary(h);
    const note = await make(h, "A", ["S–N curve", "s-n curve ", "Fatigue", "Joints", "mine"]);
    // "s-n curve" is the same free tag as "S–N curve" by normal form, so the first spelling stays (ADR-0030 d.5).
    const written = await note.text();
    assert.match(written, new RegExp(`\\[\\[term:thesis/${term}\\|S–N curve\\]\\]`));
    assert.match(written, /\[\[kw:thesis\/fatigue\|Fatigue\]\]/);
    assert.match(written, /\[\[theme:thesis\/[^|]+\|Joints\]\]/);
    assert.match(written, /"mine"/);
    const labels = ["S–N curve", "Fatigue", "Joints", "mine"];
    const [listed] = (await h.call("notes.list", {})).notes;
    assert.deepEqual(listed?.tags, labels);
    assert.deepEqual((await h.call("notes.read", { path: note.path })).tags, labels);

    // A near spelling of a term is not the term.
    const near = await make(h, "B", ["s-n curve"]);
    assert.match(await near.text(), /tags: \["s-n curve"\]/);

    await h.call("vocabulary.concept.rename", {
      conceptId: term,
      preferredLabel: "Wöhler curve",
      libraryId: "thesis",
    });
    // Another tag is added: the binding and the words stay.
    await h.call("notes.tag", { path: note.path, tags: [...labels, "later"] });
    assert.match(await note.text(), new RegExp(`\\[\\[term:thesis/${term}\\|S–N curve\\]\\]`));
    // Changes that a person makes quickly: the last one stays, and none is refused.
    await Promise.all(
      [["first"], ["first", "second"], ["third"]].map((tags) =>
        h.call("notes.tag", { path: near.path, tags }),
      ),
    );
    assert.deepEqual((await h.call("notes.read", { path: near.path })).tags, ["third"]);
    const { bound } = await h.call("notes.tagSuggestions", {});
    assert.deepEqual(
      bound.find(({ label }) => label === "S–N curve"),
      { label: "S–N curve", state: "renamed", now: "Wöhler curve" },
    );
    for (const form of ["sn curve", "stress life"])
      await h.raw("vocabulary.concept.unbind", { conceptId: term, form, libraryId: "thesis" });
    const after = await h.call("notes.tagSuggestions", {});
    assert.equal(after.bound.find(({ label }) => label === "S–N curve")?.state, "gone");
    assert.deepEqual((await h.call("notes.read", { path: note.path })).tags, [...labels, "later"]);
  }));

test("a free tag becomes a keyword only when a person accepts it, and undoing frees it again", () =>
  withHarness(async (h) => {
    await vocabulary(h);
    const a = await make(h, "A", ["Block order"]);
    const b = await make(h, "B", ["block order", "other"]);
    assert.deepEqual(await h.call("notes.tags.offer", { label: "Block order" }), {
      state: "waiting",
    });
    await h.call("notes.tags.offer", { label: "block-order" }); // the same tag is offered once
    const { proposals } = await h.call("notes.tags.list", {});
    assert.deepEqual(
      proposals.map(({ label, notes, state }) => [label, notes, state]),
      [["Block order", 2, "pending"]],
    );
    const { id, libraryId } = proposals[0] as (typeof proposals)[number];
    assert.doesNotMatch(await a.text(), /kw:/);

    await h.call("notes.tags.decide", { id, libraryId, decision: "accept" });
    assert.match(await a.text(), /\[\[kw:thesis\/block order\|Block order\]\]/);
    assert.match(await b.text(), /\[\[kw:thesis\/block order\|block order\]\]/);
    const { items } = await h.call("keywords.selection.list", {});
    assert.ok(items.some((item) => item.id === "block order" && item.resolved));

    await h.call("notes.tags.reopen", { id, libraryId });
    assert.match(await a.text(), /tags: \["Block order"\]/);
    assert.equal((await h.call("notes.tags.list", {})).proposals[0]?.state, "pending");
    assert.ok(
      !(await h.call("keywords.provenance", { libraryId })).keywords.some(
        ({ normalForm }) => normalForm === "block order",
      ),
    );
    await h.call("notes.tags.decide", { id, libraryId, decision: "reject" });
    assert.match(await a.text(), /tags: \["Block order"\]/);

    // One the library has already is only added to the project's.
    const c = await make(h, "C", ["sn curves"]);
    assert.deepEqual(await h.call("notes.tags.offer", { label: "sn curves" }), { state: "added" });
    assert.match(await c.text(), /\[\[kw:thesis\/sn curve\|sn curves\]\]/);
  }));

test("a tag the agent suggests waits for the person and goes when the note's words change", () =>
  withHarness(async (h) => {
    await vocabulary(h);
    const { projectDir } = h.fixture;
    const note = await make(h, "Load ratio", ["mine"]);
    const before = await note.text();
    const suggest = (...labels: string[]) =>
      suggestNoteTags(projectDir, {
        note: "note:load-ratio",
        tags: labels.map((label) => ({ label })),
        model: "claude-haiku-5-5",
        ts: "2026-12-24T10:00:00.000Z",
      });
    const out = suggest("Fatigue", "Mine", "wrong", "a, b");
    assert.deepEqual(
      out.suggested.map(({ label }) => label),
      ["Fatigue", "wrong"],
    );
    assert.equal(out.refused.length, 2);
    assert.equal(await note.text(), before, "the note is not written");
    const waiting = async () => (await h.call("notes.list", {})).notes[0]?.suggested ?? [];
    const [first, second] = await waiting();
    await h.call("notes.suggestion.decide", {
      path: note.path,
      id: second?.id as string,
      decision: "reject",
    });
    await h.call("notes.suggestion.decide", {
      path: note.path,
      id: first?.id as string,
      decision: "accept",
    });
    assert.match(await note.text(), /"mine","\[\[kw:thesis\/fatigue\|Fatigue\]\]"/);
    assert.equal(suggest("wrong").refused.length, 1, "a rejected tag is not suggested again");

    suggest("third");
    assert.equal((await waiting()).length, 1);
    const { revision, text } = await h.call("notes.read", { path: note.path });
    await h.call("notes.write", {
      path: note.path,
      text: `${text}\nMore words.\n`,
      baseRevision: revision,
    });
    assert.deepEqual(await waiting(), []);
    assert.throws(
      () => suggestNoteTags(projectDir, { note: "../x", tags: [], model: "m", ts: "" }),
      /not a note/,
    );
  }));
