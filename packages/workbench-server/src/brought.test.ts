import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fixturePdf } from "./fixture.js";
import { type Harness, withHarness } from "./test-support.js";
import { serveZotero, type ZoteroItem, type ZoteroLibrary } from "./zotero-fixture.js";

/** What a person made around their references in Zotero 11 (ADR-0115), as its interface answers it. */
const position = (...rects: number[][]) => JSON.stringify({ pageIndex: 0, rects });
const WEAR: ZoteroItem = {
  key: "WEAR0001",
  version: 5,
  csl: { type: "article-journal", title: "Wear of bearings", DOI: "10.5555/wear.1" },
  collections: ["COLL0002", "COLL0003"],
  notes: [
    {
      key: "NOTE0001",
      data: {
        note: '<div data-schema-version="9"><h1>On the test</h1><p>The load was <strong>too high</strong>.</p></div>',
        tags: [{ tag: "doubt" }],
      },
    },
  ],
  marks: [
    {
      key: "MARK0001",
      data: {
        annotationType: "highlight",
        annotationText: "words that were marked",
        annotationComment: "",
        annotationColor: "#5fb236",
        annotationPosition: position([72, 700, 300, 712], [72, 686, 200, 698]),
      },
    },
    {
      key: "MARK0002",
      data: {
        annotationType: "underline",
        annotationText: "underlined words",
        annotationComment: "why this?",
        annotationColor: "#ff6666",
        annotationPosition: position([72, 600, 300, 612]),
        tags: [{ tag: "check" }],
      },
    },
    {
      key: "MARK0003",
      data: {
        annotationType: "ink",
        annotationComment: "",
        annotationPosition: JSON.stringify({ pageIndex: 0, width: 2, paths: [[1, 1, 2, 2]] }),
      },
    },
  ],
};

async function withWear(
  run: (h: Harness, library: ZoteroLibrary, pdf: string) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "wb-brought-"));
  const pdf = join(dir, "wear.pdf");
  await writeFile(pdf, fixturePdf("Wear of bearings"));
  const library: ZoteroLibrary = {
    open: true,
    allowed: true,
    items: [{ ...WEAR, pdf }],
    loose: [{ key: "NOTE0009", version: 3, data: { note: "<p>A note alone</p>" } }],
    collections: [
      { key: "COLL0001", name: "Thesis" },
      { key: "COLL0002", name: "Chapter 2", parent: "COLL0001" },
      { key: "COLL0003", name: "Métodos" },
      { key: "COLL0004", name: "Elsewhere" },
    ],
  };
  const zotero = await serveZotero(library);
  try {
    await withHarness((h) => run(h, library, pdf), { env: { KINQUIRIA_ZOTERO: zotero.origin } });
  } finally {
    await zotero.close();
    await rm(dir, { recursive: true, force: true });
  }
}
const READ = {
  libraryId: "thesis",
  place: "users/0",
  what: "all",
  pdfs: true,
  notes: true,
  collections: true,
} as const;
const waiting = async ({ call }: Harness) =>
  (await call("imports.list", {})).documents.find(({ source }) => source.startsWith("Zotero"));

test("notes, marks and collections wait with their document, and are the person's own once it is in a library", () =>
  withWear(async (h, library) => {
    const { call, fixture } = h;
    const read = await call("library.zotero.read", READ);
    // One of them is of no reference, and a drawing by hand has nothing that a note can keep.
    assert.equal(read.notes, 4);
    assert.equal(read.documents, 1);
    assert.ok((await call("notes.list", {})).notes.some(({ title }) => title === "A note alone"));
    const row = await waiting(h);
    assert.deepEqual(row?.comesWith, {
      notes: 1,
      marks: 2,
      collections: [["Thesis", "Chapter 2"], ["Métodos"]],
    });
    const before = (await call("notes.list", {})).notes.length;
    const { sourceId } = await call("imports.promote", { id: row.id, libraryId: "thesis" });
    const qualifiedRef = `thesis:${sourceId}`;
    const { files } = await call("library.source", { qualifiedRef });
    const byteHash = files[0]?.byteHash as string;
    const { annotations } = await call("annotations.list", { qualifiedRef, byteHash });
    const [note, highlight, underline] = annotations;
    assert.equal(annotations.length, 3);
    assert.deepEqual(note?.anchor.rects, [], "on the source as a whole");
    assert.equal(note?.text, "# On the test\n\nThe load was **too high**.");
    assert.deepEqual(note?.tags, ["doubt"]);
    assert.equal(note?.created, "2026-03-04T05:06:07.000Z");
    assert.deepEqual(
      [highlight?.kind, highlight?.color, highlight?.text, highlight?.current],
      ["highlight", "green", "", true],
    );
    // From the bottom left of a page of 792 points to its top left.
    assert.deepEqual(highlight?.anchor.rects, [
      [72, 80, 228, 12],
      [72, 94, 128, 12],
    ]);
    assert.deepEqual(
      [underline?.kind, underline?.color, underline?.text, underline?.tags],
      ["note", "pink", "why this?", ["check"]],
    );
    assert.equal((await call("notes.list", {})).notes.length, before + 3);

    const { themes } = await call("taxonomy.get", { libraryId: "thesis" });
    const [thesis, chapter] = ["Thesis", "Chapter 2"].map((label) =>
      themes.find((theme) => theme.label === label),
    );
    assert.equal(chapter?.parentId, thesis?.id);
    assert.equal(
      themes.some(({ label }) => label === "Elsewhere"),
      false,
      "nothing of it is in that one",
    );
    const mine = await call("taxonomy.reference", { ref: qualifiedRef });
    assert.deepEqual(mine.themes.map(({ label, state }) => [label, state]).sort(), [
      ["Chapter 2", "confirmed"],
      ["Métodos", "confirmed"],
    ]);

    // What the person deletes here does not come back; a note that is new there comes, though its reference is the same.
    await unlink(join(fixture.projectDir, note?.notePath as string));
    const [item] = library.items as [ZoteroItem];
    library.items = [
      {
        ...item,
        notes: [
          ...(item.notes ?? []),
          { key: "NOTE0002", version: 9, data: { note: "<p>A second thought</p>" } },
        ],
      },
    ];
    const places = await call("library.zotero.places", {});
    assert.equal(places.state === "ready" && places.places[0]?.read?.changed, 1);
    const again = await call("library.zotero.read", { ...READ, what: "changed" });
    assert.deepEqual([again.documents, again.alreadyInInbox, again.notes], [1, 1, 1]);
    const now = await call("annotations.list", { qualifiedRef, byteHash });
    assert.deepEqual(
      now.annotations.filter(({ anchor }) => anchor.rects.length === 0).map(({ text }) => text),
      ["A second thought"],
    );
  }));

test("with no PDF copied, the marks are one note with their words and pages, which names the reference", () =>
  withWear(async (h) => {
    await h.call("library.zotero.read", { ...READ, pdfs: false, collections: false });
    const row = await waiting(h);
    const { sourceId } = await h.call("imports.promote", {
      id: row?.id as string,
      libraryId: "thesis",
    });
    const { notes } = await h.call("notes.list", {});
    const texts = await Promise.all(
      notes.map(({ path }) => readFile(join(h.fixture.projectDir, path), "utf8")),
    );
    const mine = texts.filter((text) => text.includes(`[[ref:thesis:${sourceId}]]`));
    assert.equal(mine.length, 2);
    assert.ok(mine.some((text) => text.includes("# On the test\n\nThe load")));
    const marks = mine.find((text) => text.includes("> words that were marked")) ?? "";
    assert.ok(marks.includes("> underlined words\n\nwhy this? (p. 1)"));
  }));

test("a reference that a library has already takes the notes of its document, and one that is discarded loses them", () =>
  withWear(async (h) => {
    const { call, fixture } = h;
    await writeFile(
      join(fixture.projectDir, "one.bib"),
      "@article{w, title={Wear of bearings}, doi={10.5555/wear.1}}",
    );
    const bib = await call("library.importFile", { path: "one.bib", libraryId: "thesis" });
    const { sourceId } = await call("imports.promote", {
      id: bib.documentIds?.[0] as string,
      libraryId: "thesis",
    });
    const qualifiedRef = `thesis:${sourceId}`;
    await call("library.zotero.read", { ...READ, pdfs: false });
    const row = await waiting(h);
    assert.deepEqual(row?.heldBy, { scheme: "doi", qualifiedRef, takesNotes: true });
    assert.deepEqual(await call("imports.joinMany", { ids: [row.id] }), {
      results: [{ id: row.id }],
    });
    assert.equal((await call("taxonomy.reference", { ref: qualifiedRef })).themes.length, 2);

    const other = withWear(async (second) => {
      await second.call("library.zotero.read", READ);
      const { id } = (await waiting(second)) ?? { id: "" };
      await second.call("imports.discard", { id });
      const notes = (await second.call("notes.list", {})).notes.length;
      const read = await second.call("library.zotero.read", READ);
      assert.equal(read.notes, 3, "read again, they come again");
      assert.equal((await second.call("notes.list", {})).notes.length, notes);
    });
    await other;
  }));

test("what changes there comes, and what the person took away here does not come back with it", () =>
  withWear(async (h, library) => {
    const { call } = h;
    // Read without its notes: they are all new the first time they are asked for.
    await call("library.zotero.read", { ...READ, notes: false });
    const first = await call("library.zotero.read", { ...READ, what: "changed" });
    assert.equal(first.notes, 4);
    const row = await waiting(h);
    const { sourceId } = await call("imports.promote", {
      id: row?.id as string,
      libraryId: "thesis",
    });
    const ref = `thesis:${sourceId}`;
    const { themes } = await call("taxonomy.get", { libraryId: "thesis" });
    const [from, to] = ["Métodos", "Thesis"].map(
      (label) => themes.find((theme) => theme.label === label)?.id as string,
    ) as [string, string];
    await call("taxonomy.assign.override", { sourceRef: ref, themeId: to, fromThemeId: from });

    // Its title is edited there, which makes a new document here, and there is a note of no reference more.
    const [item] = library.items as [ZoteroItem];
    library.items = [{ ...item, version: 20, csl: { ...item.csl, title: "Wear of the bearings" } }];
    library.loose = [
      ...(library.loose ?? []),
      { key: "NOTE0010", version: 21, data: { note: `<h1>${"Long ".repeat(30)}end</h1>` } },
    ];
    const places = await call("library.zotero.places", {});
    assert.equal(places.state === "ready" && places.places[0]?.read?.changed, 2);
    const again = await call("library.zotero.read", { ...READ, what: "changed" });
    assert.deepEqual([again.documents, again.notes], [1, 1]);
    const edited = (await call("imports.list", {})).documents.find(
      ({ state, source }) => state === "waiting" && source.startsWith("Zotero"),
    );
    assert.equal(edited?.comesWith, undefined);
    await call("imports.joinMany", { ids: [edited?.id as string] });
    assert.deepEqual(
      (await call("taxonomy.reference", { ref })).themes.map(({ label }) => label).sort(),
      ["Chapter 2", "Thesis"],
    );
    const { notes } = await call("notes.list", {});
    const long = notes.find(({ title }) => title.startsWith("Long"));
    const text = await readFile(join(h.fixture.projectDir, long?.path as string), "utf8");
    assert.match(text, /Long end$/m, "a title that is cut leaves the whole line in the note");
  }));

test("marks of another edition of the PDF are not put on the one that the library has", () =>
  withWear(async (h) => {
    const { call, fixture } = h;
    await writeFile(join(fixture.projectDir, "other.pdf"), fixturePdf("Another edition"));
    await writeFile(
      join(fixture.projectDir, "one.bib"),
      "@article{w, title={Wear of bearings}, doi={10.5555/wear.1}}",
    );
    const bib = await call("library.importFile", { path: "one.bib", libraryId: "thesis" });
    const { sourceId } = await call("imports.promote", {
      id: bib.documentIds?.[0] as string,
      libraryId: "thesis",
    });
    const qualifiedRef = `thesis:${sourceId}`;
    await call("library.attachFile", {
      libraryId: "thesis",
      sourceId,
      path: join(fixture.projectDir, "other.pdf"),
    });
    await call("library.zotero.read", READ);
    const row = await waiting(h);
    await call("imports.joinMany", { ids: [row?.id as string] });
    const { files } = await call("library.source", { qualifiedRef });
    const lists = await Promise.all(
      files.map(({ byteHash }) => call("annotations.list", { qualifiedRef, byteHash })),
    );
    const all = lists.flatMap(({ annotations }) => annotations);
    const placed = all.filter(({ anchor }) => anchor.rects.length > 0);
    assert.equal(placed.length, 0);
    assert.ok(all.some(({ text }) => text.includes("> words that were marked")));
  }));
