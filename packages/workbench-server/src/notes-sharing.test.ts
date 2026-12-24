import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { formatNote, layoutPath, layoutRelative, parseNote, type Reference } from "@kinquiria/core";
import { createAnnotationsService } from "./annotations.js";
import { createDocumentService } from "./documents.js";
import { createNotesService } from "./notes.js";
import { listReferences, readReferences } from "./reference-index.js";

/** Private and public notes (ADR-0063): two projects that use one library. */
const passage = (id: string, project: string, source = "lab:S-0001"): string =>
  formatNote({
    reference: {
      id,
      type: "source-passage",
      created: "2026-12-01T10:00:00.000Z",
      title: "Load ratio",
      origin: { by: "person", actor: { id: "human:marta" }, project, from: "reader" },
      anchor: {
        target: { source },
        locator: {
          assetId: `sha256:${"a".repeat(64)}`,
          selectors: [
            {
              type: "FragmentSelector",
              conformsTo: "http://tools.ietf.org/rfc/rfc3778",
              value: "page=3",
            },
            { type: "TextQuoteSelector", exact: "The ratio drifts." },
          ],
        },
        rects: [[1, 2, 3, 4]],
      },
    } as unknown as Reference,
    body: "# Load ratio\n\nCompare with the standard.",
  });

async function withProjects(
  run: (ctx: {
    root: string;
    project(id: string): {
      dir: string;
      notes: ReturnType<typeof createNotesService>;
      annotations: ReturnType<typeof createAnnotationsService>;
      put(name: string, text: string): Promise<void>;
    };
    library: { id: string; root: string; name: string; readOnly: boolean };
  }) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "wb-share-"));
  const library = { id: "lab", root: join(root, "lab"), name: "Lab", readOnly: false };
  await mkdir(library.root, { recursive: true });
  // Without a descriptor, a project is called by its folder.
  const project = (id: string) => {
    const dir = join(root, id);
    mkdirSync(dir, { recursive: true });
    const now = () => new Date("2026-12-24T09:00:00Z");
    const documents = createDocumentService({ projectDir: dir, changed: () => undefined });
    return {
      dir,
      notes: createNotesService({
        projectDir: dir,
        now,
        documents,
        mapFiles: async () => new Map(),
        libraries: () => [library],
      }),
      annotations: createAnnotationsService({
        projectDir: dir,
        now,
        changed: () => undefined,
        libraries: () => [library],
      }),
      put: async (name: string, text: string) => {
        await mkdir(layoutPath(dir, "notes"), { recursive: true });
        await writeFile(layoutPath(dir, "notes", name), text);
      },
    };
  };
  try {
    await run({ root, project, library });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const path = layoutRelative("notes", "ratio.md");

test("a shared note moves to the library and keeps its address, its text and its uses in its project", () =>
  withProjects(async ({ project, library }) => {
    const mine = project("mine");
    await mine.put("ratio.md", passage("R-00000001", "mine"));
    await mine.put("b.md", "# B\n\nSee [[Load ratio]].\n");
    assert.deepEqual((await mine.notes.list()).notes[1]?.sharing, {
      library: "Lab",
      state: "private",
    });
    await mine.notes.share({ path, public: true });
    assert.equal(existsSync(layoutPath(mine.dir, "notes", "ratio.md")), false);
    assert.deepEqual(await readdir(join(library.root, "notes")), ["R-00000001.ratio.md"]);

    const listed = (await mine.notes.list()).notes.find((note) => note.path === path);
    assert.equal(listed?.sharing?.state, "public");
    assert.equal(listed?.uses, 1, "the note that links to it still finds it");
    const { annotations } = await mine.annotations.list({
      qualifiedRef: "lab:S-0001",
      byteHash: `sha256:${"a".repeat(64)}`,
    });
    assert.deepEqual(
      annotations.map(({ notePath }) => notePath),
      [path],
    );
    assert.equal(listReferences(mine.dir, [library]).length, 1);

    // It is still the person's to change, there where it is.
    await mine.notes.rename({ path, title: "Ratio of loads" });
    await mine.annotations.update({ id: "R-00000001", text: "New words." });
    const held = await readFile(join(library.root, "notes", "R-00000001.ratio.md"), "utf8");
    assert.match(held, /Ratio of loads/);
    assert.match(held, /New words\./);
    // A new note does not take its name.
    assert.ok(mine.notes.takenNames().has("ratio.md"));

    await mine.notes.share({ path, public: false });
    assert.deepEqual(await readdir(join(library.root, "notes")), []);
    assert.equal(existsSync(layoutPath(mine.dir, "notes", "ratio.md")), true);
  }));

test("another project reads, cites and copies it, and cannot change it", () =>
  withProjects(async ({ project, library }) => {
    const mine = project("mine");
    const other = project("other");
    await mine.put("ratio.md", passage("R-00000001", "mine"));
    await mine.notes.share({ path, public: true });

    assert.deepEqual((await other.notes.list()).notes, []);
    await assert.rejects(other.notes.read(path), { code: "not_found" });
    const { notes } = other.notes.shared({ qualifiedRef: "lab:S-0001" });
    assert.deepEqual(
      notes.map(({ text, ...rest }) => ({ ...rest, text: text.includes("Compare") })),
      [
        {
          id: "R-00000001",
          libraryId: "lab",
          author: "marta",
          project: "mine",
          copied: false,
          page: 3,
          text: true,
        },
      ],
    );
    assert.deepEqual(mine.notes.shared({ qualifiedRef: "lab:S-0001" }).notes, []);
    assert.ok(readReferences(other.dir, [library])("R-00000001"), "it can be cited");

    const copied = await other.notes.copy({ libraryId: "lab", id: "R-00000001" });
    const parsed = parseNote(await readFile(layoutPath(other.dir, "notes", "ratio.md"), "utf8"));
    assert.ok("note" in parsed);
    assert.notEqual(parsed.note.reference.id, "R-00000001");
    assert.equal(parsed.note.reference.origin.project, "other");
    assert.equal(copied.path, path);
    assert.equal(other.notes.shared({ qualifiedRef: "lab:S-0001" }).notes[0]?.copied, true);
  }));

test("a note on nothing of a library, and a read-only library, are refused", () =>
  withProjects(async ({ project, library }) => {
    const mine = project("mine");
    const { path: free } = await mine.notes.create({ title: "Free" });
    await assert.rejects(mine.notes.share({ path: free, public: true }), { code: "rejected" });
    assert.equal((await mine.notes.list()).notes[0]?.sharing, undefined);
    await mine.put("ratio.md", passage("R-00000001", "mine"));
    library.readOnly = true;
    await assert.rejects(mine.notes.share({ path, public: true }), { code: "read_only_library" });
    assert.equal((await mine.notes.list()).notes[1]?.sharing?.state, "read_only");
    assert.equal(existsSync(join(library.root, "notes")), false);
  }));
