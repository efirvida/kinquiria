import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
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
    await mkdir(join(dir, "notes", "sub"), { recursive: true });
    await writeFile(
      join(dir, "notes", "a.md"),
      '---\nid: A\ntags: ["S–N curve", "fatigue"]\n---\nbody\n',
    );
    await writeFile(
      join(dir, "notes", "sub", "b.md"),
      "---\ntitle: b\ntags:\n  - s-n curve\n  - creep\n---\n",
    );
    await writeFile(join(dir, "notes", "c.md"), "# no front matter\n");
    const service = createNoteTagsService({
      projectDir: dir,
      themes: () => [
        { id: "T-2", label: "Fatigue" },
        { id: "T-1", label: "Adhesives" },
        { id: "T-9", label: "adhesives" },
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
        { id: "T-1", label: "Adhesives" },
        { id: "T-2", label: "Fatigue" },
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
