import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { errorOf, type Harness, withHarness } from "./test-support.js";
import { serveZotero, type ZoteroItem, type ZoteroLibrary } from "./zotero-fixture.js";

const joint: ZoteroItem = {
  key: "AAAA1111",
  version: 5,
  csl: {
    type: "article-journal",
    title: "Creep of bonded joints",
    author: [{ family: "Nkeng", given: "E." }],
    issued: { "date-parts": [[2018]] },
    DOI: "10.5555/zotero.creep",
  },
  tags: ["creep", "adhesives"],
  citationKey: "nkeng2018creep",
  collections: ["COLL0001"],
};
const book: ZoteroItem = {
  key: "BBBB2222",
  version: 7,
  csl: { type: "book", title: "Handbook of adhesion", issued: { "date-parts": [[2005]] } },
};

async function withZotero(
  run: (harness: Harness, library: ZoteroLibrary, dir: string) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "wb-zotero-"));
  const library: ZoteroLibrary = {
    open: true,
    allowed: true,
    items: [joint, book],
    collections: [
      { key: "COLL0002", name: "Creep", parent: "COLL0001" },
      { key: "COLL0001", name: "Thesis" },
    ],
  };
  const zotero = await serveZotero(library);
  try {
    await withHarness((harness) => run(harness, library, dir), {
      env: { KINQUIRIA_ZOTERO: zotero.origin },
    });
  } finally {
    await zotero.close();
    await rm(dir, { recursive: true, force: true });
  }
}

test("the references of a place wait for review with their tags, key and PDF, and only what changed is read again", () =>
  withZotero(async ({ call }, library, dir) => {
    const pdf = join(dir, "creep.pdf");
    await writeFile(pdf, "%PDF-1.4\nnot a whole one\n%%EOF\n");
    library.items = [{ ...joint, pdf }, book];
    const before = (await call("imports.list", {})).documents.length;
    assert.deepEqual(await call("library.zotero.places", {}), {
      state: "ready",
      places: [
        { id: "users/0", name: "", depth: 0, references: 2 },
        { id: "users/0/collections/COLL0001", name: "Thesis", depth: 1, references: 1 },
        { id: "users/0/collections/COLL0002", name: "Creep", depth: 2, references: 0 },
      ],
    });
    const place = {
      libraryId: "thesis",
      place: "users/0",
      pdfs: true,
      notes: true,
      collections: true,
    } as const;
    const first = await call("library.zotero.read", { ...place, what: "all" });
    assert.deepEqual(first, { documents: 2, alreadyInInbox: 0, pdfs: 1, withoutPdf: [], notes: 0 });
    const waiting = (await call("imports.list", {})).documents;
    assert.equal(waiting.length, before + 2);
    const row = waiting.find((one) => one.fields.doi === "10.5555/zotero.creep");
    assert.ok(row);
    assert.equal(row.source, "Zotero, My Library");
    assert.equal(row.entryKey, "nkeng2018creep");
    assert.equal(row.hasPdf, true);
    assert.deepEqual(row.fields.keywords, ["creep", "adhesives"]);
    // The address Zotero gives an item is not a key anybody would cite it by.
    const other = waiting.find((one) => one.fields.title === "Handbook of adhesion");
    assert.ok(other && other.entryKey === undefined && other.hasPdf === undefined);

    // It enters a library as any other document, and its PDF with it.
    const { sourceId } = await call("imports.promote", { id: row.id, libraryId: "thesis" });
    const reference = await call("library.source", { qualifiedRef: `thesis:${sourceId}` });
    assert.equal(reference.files[0]?.kind, "PDF");

    library.items = [
      library.items[0] as ZoteroItem,
      { ...book, version: 9, csl: { ...book.csl, publisher: "A press" } },
    ];
    const places = await call("library.zotero.places", {});
    assert.ok(places.state === "ready");
    assert.equal(places.places[0]?.read?.changed, 1);
    const again = await call("library.zotero.read", { ...place, what: "changed" });
    assert.equal(again.documents, 1);
    assert.equal(again.alreadyInInbox, 0);
    const whole = await call("library.zotero.read", { ...place, what: "all" });
    assert.deepEqual([whole.documents, whole.alreadyInInbox], [2, 2]);
  }));

test("two references with one PDF are two documents, and a file that is not a PDF is not copied", () =>
  withZotero(async ({ call }, library, dir) => {
    const [pdf, secret] = [join(dir, "book.pdf"), join(dir, "key.pdf")];
    await writeFile(pdf, "%PDF-1.4\nchapters\n%%EOF\n");
    await writeFile(secret, "something private");
    library.items = [
      { ...joint, pdf },
      { ...book, pdf },
      { ...book, key: "CCCC3333", pdf: secret, csl: { ...book.csl, title: "Other" } },
    ];
    const read = await call("library.zotero.read", {
      libraryId: "thesis",
      place: "users/0",
      what: "all",
      pdfs: true,
      notes: true,
      collections: true,
    });
    assert.deepEqual([read.documents, read.alreadyInInbox, read.pdfs], [3, 0, 2]);
    assert.deepEqual(read.withoutPdf, ["Other"]);
  }));

test("Zotero closed, Zotero that does not allow it, and a place that is not one", async () => {
  await withZotero(async ({ call, raw }, library) => {
    const read = { libraryId: "thesis", what: "all", pdfs: false, notes: true, collections: true };
    const place = "users/0/items/../../../connector";
    const refused = await raw("library.zotero.read", { ...read, place });
    assert.equal(errorOf(refused).code, "not_found");
    library.allowed = false;
    assert.deepEqual(await call("library.zotero.places", {}), { state: "forbidden" });
    assert.match(
      errorOf(await raw("library.zotero.read", { ...read, place: "users/0" })).message,
      /does not let other programs/,
    );
    library.open = false;
    assert.deepEqual(await call("library.zotero.places", {}), { state: "closed" });
  });
});
