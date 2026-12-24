import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { buildAnchor, formatAnnotation } from "@kinquiria/library";
import { noteMarkdown } from "./notebook-notes.js";
import { createNoteTagsService } from "./notes-tags.js";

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
        { label: "fatigue", count: 1 },
        { label: "Crack growth", count: 0 },
      ],
      themes: [
        { id: "T-1", label: "Adhesives", includes: ["bond line", "interface failure"] },
        { id: "T-2", label: "Fatigue", includes: [] },
      ],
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
    assert.deepEqual(await service.suggestions(), { used: [], keywords: [], themes: [] });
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
