import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type EndnoteItem, makeEndnote, packEndnote } from "./endnote-fixture.js";
import { errorOf, withHarness } from "./test-support.js";

const PDF = "%PDF-1.4\nnot a whole one\n%%EOF\n";
const ITEMS: readonly EndnoteItem[] = [
  {
    pdf: { address: "internal-pdf://0123456789/Nkeng 2018.pdf", file: PDF },
    fields: {
      author: "Nkeng, E.\rInstitute of Joints,, Division 2,\rWHO,",
      year: "2018",
      title: "Creep of bonded joints",
      secondary_title: "Int. J. Adhesion",
      electronic_resource_number: "ARTN 103\rhttps://doi.org/10.5555/endnote.creep",
      keywords: "creep\radhesives; joints",
      isbn: "0143-7496",
    },
  },
  {
    type: 1,
    pdf: { address: "internal-pdf://2222222222/lost.pdf" },
    fields: {
      title: "Handbook of adhesion",
      year: "2005",
      isbn: "978-0-471-80874-9",
      research_notes: "Chapter 4 is the one.\rAsk Ana.",
    },
  },
  { trashed: true, fields: { title: "Thrown away", year: "2001" } },
  {
    pdf: { address: "internal-pdf://../../secret.pdf" },
    fields: { title: "With a path that leaves the folder", year: "in press" },
  },
];

const inFolder = async (run: (dir: string) => Promise<void>) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-endnote-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

test("a library of EndNote waits for review with its keywords and PDFs, from its folder and from one file", () =>
  inFolder((dir) =>
    withHarness(async ({ call, raw }) => {
      const library = await makeEndnote(dir, "Thesis", ITEMS);
      await writeFile(join(dir, "secret.pdf"), PDF);
      const before = (await call("imports.list", {})).documents.length;
      const bytes = await readFile(join(dir, "Thesis.Data", "sdb", "sdb.eni"));
      const found = { name: "Thesis", references: 3, pdfs: 2, pdfsAway: 0, notes: 1 };
      assert.deepEqual(await call("library.endnote.look", { path: library }), found);
      // One that is stopped says how many were left, and another cannot begin meanwhile.
      const asked = { path: library, libraryId: "thesis", pdfs: true, notes: true };
      const going = call("library.endnote.read", asked);
      assert.equal((await raw("library.endnote.read", asked)).ok, false);
      await call("library.bringing.stop", {});
      assert.deepEqual(await going, {
        documents: 0,
        alreadyInInbox: 0,
        pdfs: 0,
        withoutPdf: [],
        notes: 0,
        left: 3,
      });
      const read = await call("library.endnote.read", {
        path: library,
        libraryId: "thesis",
        pdfs: true,
        notes: true,
      });
      assert.deepEqual(read, {
        documents: 3,
        alreadyInInbox: 0,
        pdfs: 1,
        withoutPdf: ["Handbook of adhesion"],
        notes: 1,
      });
      const waiting = (await call("imports.list", {})).documents;
      assert.equal(waiting.length, before + 3);
      const row = waiting.find((one) => one.fields.doi === "10.5555/endnote.creep");
      assert.ok(row);
      assert.equal(row.source, "EndNote, Thesis");
      assert.deepEqual(row.fields.keywords, ["creep", "adhesives", "joints"]);
      assert.deepEqual(row.fields.authors, ["Nkeng, E.", "Institute of Joints, Division 2", "WHO"]);
      // EndNote's own file is as it was.
      assert.deepEqual(await readFile(join(dir, "Thesis.Data", "sdb", "sdb.eni")), bytes);

      const packed = await packEndnote(library, ITEMS);
      assert.deepEqual(await call("library.endnote.look", { path: packed }), found);
      const again = await call("library.endnote.read", {
        path: packed,
        libraryId: "thesis",
        pdfs: true,
        notes: true,
      });
      assert.equal(again.pdfs, 0, "the PDF is here already");
      assert.equal(again.alreadyInInbox >= 1, true);
    }),
  ));

test("a PDF that was away when its reference was read goes to it when the library is read again", () =>
  inFolder((dir) =>
    withHarness(async ({ call }) => {
      const two = [ITEMS[0], { ...ITEMS[0], fields: { title: "Wear of bearings", year: "2011" } }];
      const library = await makeEndnote(dir, "Thesis", two as EndnoteItem[]);
      const [there, away] = [join(dir, "Thesis.Data", "PDF"), join(dir, "elsewhere")];
      await rename(there, away);
      const read = { path: library, libraryId: "thesis", pdfs: true, notes: true };
      assert.equal((await call("library.endnote.read", read)).pdfs, 0);
      const rows = async () =>
        (await call("imports.list", {})).documents.filter(({ source }) =>
          source.startsWith("EndNote"),
        );
      const [waits, added] = await rows();
      assert.ok(waits && added);
      const { sourceId } = await call("imports.promote", { id: added.id, libraryId: "thesis" });
      await rename(away, there);
      const again = await call("library.endnote.read", read);
      assert.deepEqual([again.alreadyInInbox, again.pdfs], [2, 2]);
      assert.equal((await rows())[0]?.hasPdf, true, "the one that waits");
      const detail = await call("library.source", { qualifiedRef: `thesis:${sourceId}` });
      assert.equal(
        detail.files.filter(({ kind }) => kind === "PDF").length,
        1,
        "the one in a library",
      );
      assert.equal((await call("library.endnote.read", read)).pdfs, 0, "once");
    }),
  ));

test("a library without its folder says so, and one without its PDFs says how many are away", () =>
  inFolder((dir) =>
    withHarness(async ({ call, raw }) => {
      const library = await makeEndnote(dir, "Thesis", ITEMS);
      await rename(join(dir, "Thesis.Data", "PDF"), join(dir, "elsewhere"));
      assert.deepEqual(await call("library.endnote.look", { path: library }), {
        name: "Thesis",
        references: 3,
        pdfs: 0,
        pdfsAway: 2,
        notes: 1,
      });
      await rename(join(dir, "Thesis.Data"), join(dir, "moved"));
      const alone = errorOf(await raw("library.endnote.look", { path: library }));
      assert.match(alone.message, /folder of this library is not beside it/);
    }),
  ));

test("the XML of EndNote is read like the library, and what is not one is refused with what to do", () =>
  inFolder((dir) =>
    withHarness(async ({ call, raw }) => {
      await mkdir(join(dir, "Old.Data", "PDF", "33"), { recursive: true });
      await writeFile(join(dir, "Old.Data", "PDF", "33", "a.pdf"), PDF);
      const xml = join(dir, "Old.xml");
      const styled = (text: string) =>
        `<style face="normal" font="default" size="100%">${text}</style>`;
      await writeFile(
        xml,
        `<?xml version="1.0" encoding="UTF-8" ?><xml><records><record><database name="Old.enl" path="C:\\Old.enl">Old.enl</database><rec-number>7</rec-number><ref-type name="Journal Article">17</ref-type><contributors><authors><author>${styled("Ruiz, Ana")}</author><author>${styled("Lee, B.")}</author></authors></contributors><titles><title>${styled("Fatigue &amp; wear of H")}<style face="subscript" font="default" size="100%">2</style>${styled("O pumps")}</title><secondary-title>${styled("Wear")}</secondary-title></titles><keywords><keyword>${styled("fatigue")}</keyword><keyword>${styled("wear")}</keyword></keywords><dates><year>${styled("1999")}</year></dates><urls><pdf-urls><url>internal-pdf://33/a.pdf</url></pdf-urls></urls><electronic-resource-num>${styled("10.5555/old.wear")}</electronic-resource-num><research-notes>${styled("Ask Ana.")}</research-notes></record></records></xml>`,
      );
      assert.deepEqual(await call("library.endnote.look", { path: xml }), {
        name: "Old",
        references: 1,
        pdfs: 1,
        pdfsAway: 0,
        notes: 1,
      });
      const read = await call("library.endnote.read", {
        path: xml,
        libraryId: "thesis",
        pdfs: true,
        notes: true,
      });
      assert.deepEqual([read.documents, read.pdfs, read.notes], [1, 1, 1]);
      const row = (await call("imports.list", {})).documents.find(
        (one) => one.fields.doi === "10.5555/old.wear",
      );
      assert.equal(row?.fields.title, "Fatigue & wear of H2O pumps");
      assert.deepEqual(row?.fields.authors, ["Ruiz, Ana", "Lee, B."]);

      const refused = async (name: string, content: string | Buffer) => {
        await writeFile(join(dir, name), content);
        return errorOf(await raw("library.endnote.look", { path: join(dir, name) })).message;
      };
      assert.match(await refused("Older.enl", "not a database of today"), /older EndNote/);
      assert.match(await refused("Page.xml", "<html></html>"), /not a library of EndNote/);
      assert.match(await refused("Broken.enlx", "nothing"), /could not be read/);
      // A copy that was cut or changed on its way: nothing of it is taken as if it were whole.
      const whole = await readFile(await packEndnote(await makeEndnote(dir, "Whole", []), []));
      const hurt = Buffer.from(whole);
      hurt.fill(0x55, 200, 260);
      assert.match(await refused("Hurt.enlx", hurt), /could not be read/);
      assert.match(await refused("Cut.enlx", whole.subarray(0, 300)), /could not be read/);
    }),
  ));
