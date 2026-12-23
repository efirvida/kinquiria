import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath, layoutRelative, parseNote } from "@kinquiria/core";
import { createDocumentService, revisionOf } from "./documents.js";
import { InvalidParams } from "./errors.js";
import { createNotesService, MAX_NOTE_BYTES } from "./notes.js";
import { errorOf, withHarness } from "./test-support.js";

const FOLDER = layoutRelative("applicationFolder");
const note = (name: string) => layoutRelative("notes", name);

const CORE_NOTE = `---
id: R-0a1b2c3d
type: source-passage
created: "2026-12-01T10:00:00Z"
---
`;

async function withNotes(
  run: (ctx: {
    dir: string;
    notes: ReturnType<typeof createNotesService>;
    changes: string[][];
    maps: Map<string, string[]>;
  }) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "wb-notes-"));
  const dir = join(root, "project");
  await mkdir(layoutPath(dir, "notes"), { recursive: true });
  await writeFile(join(dir, FOLDER, "project.yaml"), "name: p\n");
  await writeFile(join(dir, "outside.md"), "# Not a note\n");
  const changes: string[][] = [];
  const documents = createDocumentService({
    projectDir: dir,
    changed: (paths) => changes.push([...paths]),
  });
  const maps = new Map<string, string[]>();
  const notes = createNotesService({
    projectDir: dir,
    now: () => new Date("2026-12-08T09:00:00Z"),
    documents,
    mapFiles: async () => maps,
  });
  try {
    await run({ dir, notes, changes, maps });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const put = (dir: string, name: string, text: string) =>
  writeFile(layoutPath(dir, "notes", name), text);

async function rejected(operation: () => Promise<unknown>, code: string, what: string) {
  await assert.rejects(operation, (error: Error & { code?: string }) => error.code === code, what);
}

test("the list says where each note lives and how many places use it", () =>
  withNotes(async ({ dir, notes, maps }) => {
    await put(
      dir,
      "spectrum.md",
      "---\ntags: [fatigue, spectrum-loading]\n---\n\n# Spectrum loading\n\nSee [[Rainflow counting]] and [[Missing note]].\n",
    );
    await put(dir, "rainflow.md", "# Rainflow counting\n\nBlocks.\n");
    await put(dir, "okonkwo.md", `${CORE_NOTE}\n# Okonkwo\n`);
    await put(dir, "cell.md", "---\ntype: figure\n---\n\n# A cell\n");
    maps.set(note("spectrum.md"), ["maps/bonded.canvas", "maps/b3.canvas"]);
    const { notes: listed } = await notes.list();
    assert.deepEqual(
      listed.map(({ name, origin, uses }) => [name, origin, uses]),
      [
        ["cell", "cell", 0],
        ["okonkwo", "source", 0],
        ["rainflow", "free", 1], // linked by [[Rainflow counting]] (its title), from spectrum
        ["spectrum", "free", 2], // two maps
      ],
    );
    assert.deepEqual(
      listed.map(({ tags }) => tags),
      [[], [], [], ["fatigue", "spectrum-loading"]],
    );
  }));

test("a note is read whole with its revision, tags, link targets and backlinks", () =>
  withNotes(async ({ dir, notes, maps }) => {
    const text =
      '---\ntags:\n  - fatigue\n  - "two words"\n---\n\n# Spectrum\n\nSee [[Rainflow|the counting]] and [[C-004]] and [[Missing]].\n';
    await put(dir, "spectrum.md", text);
    await put(dir, "rainflow.md", "# Rainflow\n\nBack to [[spectrum]].\n");
    maps.set(note("spectrum.md"), ["maps/bonded.canvas"]);
    const read = await notes.read(note("spectrum.md"));
    assert.equal(read.text, text);
    assert.equal(read.revision, revisionOf(Buffer.from(text)));
    assert.deepEqual(read.tags, ["fatigue", "two words"]);
    assert.deepEqual(read.links, { Rainflow: note("rainflow.md"), "C-004": null, Missing: null });
    assert.deepEqual(read.backlinks, [
      { kind: "map", path: "maps/bonded.canvas", title: "bonded" },
      { kind: "note", path: note("rainflow.md"), title: "Rainflow" },
    ]);
    assert.match(read.updated, /^\d{4}-\d\d-\d\dT/);
  }));

test("a write is at the revision that was read, and a stale one is a conflict with the file's revision", () =>
  withNotes(async ({ dir, notes, changes }) => {
    await put(dir, "idea.md", "# Idea\n");
    const first = await notes.read(note("idea.md"));
    const saved = await notes.write({
      path: note("idea.md"),
      text: "# Idea\n\nMore.\n",
      baseRevision: first.revision,
    });
    assert.equal(await readFile(layoutPath(dir, "notes", "idea.md"), "utf8"), "# Idea\n\nMore.\n");
    assert.equal(saved.revision, revisionOf(Buffer.from("# Idea\n\nMore.\n")));
    assert.deepEqual(changes.at(-1), [note("idea.md")]);
    // Someone else changed it meanwhile.
    await put(dir, "idea.md", "# Idea\n\nTheirs.\n");
    await assert.rejects(
      () => notes.write({ path: note("idea.md"), text: "mine", baseRevision: saved.revision }),
      (error: Error & { code?: string; data?: { revision?: string } }) =>
        error.code === "conflict" &&
        error.data?.revision === revisionOf(Buffer.from("# Idea\n\nTheirs.\n")),
    );
    assert.equal(
      await readFile(layoutPath(dir, "notes", "idea.md"), "utf8"),
      "# Idea\n\nTheirs.\n",
    );
  }));

test("unicode text is written and read back as it was", () =>
  withNotes(async ({ dir, notes }) => {
    await put(dir, "idea.md", "# Idea\n");
    const { revision } = await notes.read(note("idea.md"));
    const text = "# Ideía — 疲労 ✓ 𝛔\n\nΔσ = 3 · 10⁶ ciclos\n";
    const written = await notes.write({ path: note("idea.md"), text, baseRevision: revision });
    const read = await notes.read(note("idea.md"));
    assert.equal(read.text, text);
    assert.equal(read.revision, written.revision);
  }));

test("only a note of the notes folder is read or written", () =>
  withNotes(async ({ dir, notes }) => {
    await put(dir, "idea.md", "# Idea\n");
    await put(dir, "plain.txt", "text");
    await mkdir(layoutPath(dir, "notes", "sub"));
    await put(dir, "sub/deep.md", "# Deep\n");
    await symlink(join(dir, "outside.md"), layoutPath(dir, "notes", "link.md"));
    const revision = revisionOf(Buffer.from("# Not a note\n"));
    for (const path of [
      "outside.md",
      `${FOLDER}/project.yaml`,
      note("plain.txt"),
      note("sub/deep.md"),
      note("link.md"),
      note("../project.yaml"),
      "../outside.md",
      `${layoutRelative("notes")}/../notes/../project.yaml`,
    ]) {
      await assert.rejects(() => notes.read(path), Error, `read ${path}`);
      await assert.rejects(
        () => notes.write({ path, text: "changed", baseRevision: revision }),
        Error,
        `write ${path}`,
      );
    }
    assert.equal(await readFile(join(dir, "outside.md"), "utf8"), "# Not a note\n");
    assert.equal(await readFile(join(dir, FOLDER, "project.yaml"), "utf8"), "name: p\n");
    await rejected(() => notes.read(note("absent.md")), "not_found", "absent read");
    await rejected(
      () => notes.write({ path: note("absent.md"), text: "x", baseRevision: revision }),
      "not_found",
      "absent write",
    );
  }));

test("a note is capped at 512 KiB, to read and to write", () =>
  withNotes(async ({ dir, notes }) => {
    await put(dir, "idea.md", "# Idea\n");
    const { revision } = await notes.read(note("idea.md"));
    await rejected(
      () =>
        notes.write({
          path: note("idea.md"),
          text: "x".repeat(MAX_NOTE_BYTES + 1),
          baseRevision: revision,
        }),
      "rejected",
      "write over the cap",
    );
    const exactly = "x".repeat(MAX_NOTE_BYTES);
    const written = await notes.write({
      path: note("idea.md"),
      text: exactly,
      baseRevision: revision,
    });
    assert.equal((await notes.read(note("idea.md"))).revision, written.revision);
    await put(dir, "big.md", "x".repeat(MAX_NOTE_BYTES + 1));
    await rejected(() => notes.read(note("big.md")), "rejected", "read over the cap");
    // Counted in bytes, not characters.
    await rejected(
      () =>
        notes.write({
          path: note("idea.md"),
          text: "é".repeat(MAX_NOTE_BYTES / 2 + 1),
          baseRevision: written.revision,
        }),
      "rejected",
      "multi-byte text over the cap",
    );
  }));

test("a note that is a reference stays one, with its id", () =>
  withNotes(async ({ dir, notes }) => {
    const { path } = await notes.create({ title: "Okonkwo" });
    const original = await readFile(join(dir, path), "utf8");
    const { revision } = await notes.read(path);
    const id = /^id: (R-[0-9a-f]{8})$/m.exec(original)?.[1] ?? "";
    assert.ok(id);
    for (const text of [
      "# Okonkwo, no front matter\n",
      original.replace(id, "R-ffffffff"),
      original.replace("type: note", "type: bogus"),
      original.replace(/^id: .*\n/m, ""),
    ])
      await rejected(
        () => notes.write({ path, text, baseRevision: revision }),
        "rejected",
        text.slice(0, 40),
      );
    assert.equal(await readFile(join(dir, path), "utf8"), original);
    const edited = `${original}\nMy own words.\n`;
    await notes.write({ path, text: edited, baseRevision: revision });
    assert.equal(await readFile(join(dir, path), "utf8"), edited);
  }));

test("a stale write to a reference is a conflict, not a refusal of its front matter", () =>
  withNotes(async ({ dir, notes }) => {
    await put(dir, "okonkwo.md", `${CORE_NOTE}\n# Okonkwo\n`);
    await rejected(
      () =>
        notes.write({ path: note("okonkwo.md"), text: "# changed", baseRevision: "sha256:old" }),
      "conflict",
      "stale",
    );
  }));

test("a new note is a free reference by the person, titled by its first line, and never over another", () =>
  withNotes(async ({ dir, notes, changes }) => {
    const first = await notes.create({ title: "  Spectrum loading  " });
    assert.equal(first.path, note("spectrum-loading.md"));
    const text = await readFile(layoutPath(dir, "notes", "spectrum-loading.md"), "utf8");
    assert.equal(first.revision, revisionOf(Buffer.from(text)));
    const parsed = parseNote(text);
    assert.ok("note" in parsed, "the file is a core note");
    assert.equal(parsed.note.reference.type, "note");
    assert.equal(parsed.note.reference.title, "Spectrum loading");
    assert.equal(parsed.note.reference.origin.by, "person");
    assert.equal(parsed.note.reference.origin.from, "notes");
    assert.match(parsed.note.reference.created, /^2026-12-08T09:00:00/);
    assert.match(parsed.note.body, /^# Spectrum loading/);
    assert.deepEqual(changes.at(-1), [first.path]);
    // The same title again, in other spellings that make the same file name.
    const second = await notes.create({ title: "Spectrum loading" });
    const third = await notes.create({ title: "spectrum-LOADING!" });
    assert.deepEqual(
      [second.path, third.path],
      [note("spectrum-loading-2.md"), note("spectrum-loading-3.md")],
    );
    assert.deepEqual((await readdir(layoutPath(dir, "notes"))).sort(), [
      "spectrum-loading-2.md",
      "spectrum-loading-3.md",
      "spectrum-loading.md",
    ]);
    // It is a note the list and read give back, and the person can edit what they wrote.
    const read = await notes.read(first.path);
    await notes.write({
      path: first.path,
      text: `${read.text}\nWords.\n`,
      baseRevision: read.revision,
    });
  }));

test("a title with accents or no letters of the alphabet still makes a distinct note", () =>
  withNotes(async ({ notes }) => {
    assert.equal(
      (await notes.create({ title: "Señal de fatiga: ¿qué pasó?" })).path,
      note("senal-de-fatiga-que-paso.md"),
    );
    const a = await notes.create({ title: "疲労" });
    const b = await notes.create({ title: "疲労寿命" });
    assert.deepEqual([a.path, b.path], [note("note.md"), note("note-2.md")]);
    // The title itself is kept whole in the note.
    const read = await notes.read(a.path);
    assert.match(read.text, /# 疲労\n/);
    assert.match(read.text, /title: "疲労"/);
  }));

test("a title is one line of reasonable length", () =>
  withNotes(async ({ dir, notes }) => {
    for (const title of ["", "   ", "two\nlines", "tab\there", "x".repeat(121), "nul\u0000"])
      await assert.rejects(() => notes.create({ title }), InvalidParams, JSON.stringify(title));
    assert.deepEqual(await readdir(layoutPath(dir, "notes")), []);
    await notes.create({ title: "x".repeat(120) });
  }));

test("through the server: a map's file node counts as a use, a save announces the note, and a refused path writes nothing", () =>
  withHarness(async (h) => {
    const listed = await h.call("notes.list", {});
    const okonkwo = listed.notes.find((entry) => entry.name === "reading-okonkwo");
    assert.ok(okonkwo, "the fixture's note is listed");
    assert.equal(okonkwo.origin, "free");
    // The fixture's map has the note on its canvas.
    assert.equal(okonkwo.uses, 1);
    const read = await h.call("notes.read", { path: okonkwo.path });
    assert.deepEqual(read.backlinks, [
      { kind: "map", path: "maps/fatigue.canvas", title: "fatigue" },
    ]);
    const saved = await h.call("notes.write", {
      path: okonkwo.path,
      text: `${read.text}\nA line.\n`,
      baseRevision: read.revision,
    });
    const changed = h.events.filter((e) => e.event === "files.changed") as {
      data: { paths: string[]; revisions: Record<string, string> };
    }[];
    const event = changed.find((e) => e.data.paths.includes(okonkwo.path));
    assert.ok(event, "files.changed names the note");
    assert.equal(event.data.revisions[okonkwo.path], saved.revision);
    const stale = errorOf(
      await h.raw("notes.write", { path: okonkwo.path, text: "mine", baseRevision: read.revision }),
    );
    assert.equal(stale.code, "conflict");
    assert.deepEqual(stale.data, { revision: saved.revision });
    const descriptor = join(h.fixture.projectDir, ".kinquiria/project.yaml");
    const before = readFileSync(descriptor, "utf8");
    const refused = errorOf(
      await h.raw("notes.write", {
        path: ".kinquiria/project.yaml",
        text: "name: x\n",
        baseRevision: "sha256:0",
      }),
    );
    assert.notEqual(refused.code, "conflict");
    assert.equal(readFileSync(descriptor, "utf8"), before);
  }));
