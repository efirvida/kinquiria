import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { checkBib, generateBib, generateKeyedBib } from "./index.js";

let root: string;
const prov = { importId: "IMP-1", origin: "test" };
function put(dir: string, id: string, rec: Record<string, unknown>) {
  mkdirSync(join(root, "library", dir), { recursive: true });
  writeFileSync(
    join(root, "library", dir, `${id}.json`),
    JSON.stringify({ recordVersion: "library-record.v1", id, provenance: prov, ...rec }),
  );
}
function seed() {
  put("sources", "S-0001", {
    title: "Fatigue & Fracture {of} Alloys",
    workKind: "article",
    externalIds: [{ scheme: "doi", value: "10.1000/xyz", origin: "test" }],
    keywordLabels: [],
    collectionIds: [],
  });
  put("versions", "V-0001", {
    sourceId: "S-0001",
    versionKind: "publication",
    issued: "2021-05-03",
    relations: [],
    assetIds: [],
  });
  put("authors", "A-0001", {
    displayName: "Ada Lovelace",
    familyName: "Lovelace",
    givenName: "Ada",
    orcids: [],
    aliases: [],
  });
  put("authors", "A-0002", { displayName: "Plain Name", orcids: [], aliases: [] });
  put("authorships", "AS-0001", {
    sourceVersionId: "V-0001",
    authorId: "A-0002",
    position: 2,
    role: "author",
  });
  put("authorships", "AS-0002", {
    sourceVersionId: "V-0001",
    authorId: "A-0001",
    position: 1,
    role: "author",
  });
}
beforeEach(() => {
  root = join(tmpdir(), `m6b-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(root, { recursive: true });
  seed();
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("refs.bib generation", () => {
  it("keys entries by the internal source id and orders authors by position", () => {
    const r = generateBib(root, ["S-0001"]);
    assert.deepEqual(r.problems, []);
    assert.match(r.bib, /@article\{S-0001,/);
    assert.match(r.bib, /author = \{Lovelace, Ada and Plain Name\}/);
    assert.match(r.bib, /year = \{2021\}/);
    assert.match(r.bib, /doi = \{10\.1000\/xyz\}/);
  });

  it("escapes BibTeX specials so a title cannot break the entry", () => {
    const r = generateBib(root, ["S-0001"]);
    assert.match(r.bib, /title = \{Fatigue \\& Fracture \\\{of\\\} Alloys\}/);
  });

  it("is deterministic regardless of the order ids are requested", () => {
    assert.equal(generateBib(root, ["S-0001"]).bib, generateBib(root, ["S-0001", "S-0001"]).bib);
  });

  it("reports an unknown source instead of emitting a made-up entry", () => {
    const r = generateBib(root, ["S-0001", "S-9999"]);
    assert.deepEqual(
      r.problems.map((p) => [p.sourceId, p.code]),
      [["S-9999", "source_unknown"]],
    );
    assert.ok(!r.bib.includes("S-9999"));
  });

  it("reports missing fields it cannot invent, still emitting what is known", () => {
    put("sources", "S-0002", {
      title: "No version",
      externalIds: [],
      keywordLabels: [],
      collectionIds: [],
    });
    const r = generateBib(root, ["S-0002"]);
    assert.ok(r.problems.some((p) => p.sourceId === "S-0002" && p.code === "missing_field"));
    assert.match(r.bib, /@misc\{S-0002,/);
    assert.ok(!/year =/.test(r.bib));
  });
});

describe("the fields the library record holds", () => {
  it("an article: journal, volume, pages and url come from the record", () => {
    put("versions", "V-0001", {
      sourceId: "S-0001",
      versionKind: "publication",
      issued: "2021-05-03",
      entryType: "article",
      container: "Journal of Fatigue & Co",
      volume: "12",
      pages: "100--110",
      publisher: "Not for articles",
      relations: [],
      assetIds: [],
    });
    put("sources", "S-0001", {
      title: "Fatigue & Fracture {of} Alloys",
      workKind: "article",
      externalIds: [
        { scheme: "doi", value: "10.1000/xyz", origin: "test" },
        { scheme: "url", value: "https://example.org/a_b?x=1&y=2", origin: "test" },
      ],
      keywordLabels: [],
      collectionIds: [],
    });
    const { bib } = generateBib(root, ["S-0001"]);
    assert.match(bib, /journal = \{Journal of Fatigue \\& Co\}/);
    assert.match(bib, /volume = \{12\}/);
    assert.match(bib, /pages = \{100--110\}/);
    assert.match(bib, /url = \{https:\/\/example\.org\/a_b\?x=1&y=2\}/);
    assert.ok(!/publisher/.test(bib));
  });

  it("a chapter or proceedings paper: booktitle and publisher, and inproceedings when the entry type says so", () => {
    put("sources", "S-0003", {
      title: "A chapter",
      workKind: "chapter",
      externalIds: [],
      keywordLabels: [],
      collectionIds: [],
    });
    put("versions", "V-0003", {
      sourceId: "S-0003",
      versionKind: "publication",
      issued: "2020",
      entryType: "inproceedings",
      container: "Proceedings of Things",
      publisher: "ACM",
      pages: "1-9",
      relations: [],
      assetIds: [],
    });
    put("sources", "S-0004", {
      title: "A collected chapter",
      workKind: "chapter",
      externalIds: [],
      keywordLabels: [],
      collectionIds: [],
    });
    put("versions", "V-0004", {
      sourceId: "S-0004",
      versionKind: "publication",
      issued: "2019",
      entryType: "incollection",
      container: "The Big Book",
      publisher: "Springer",
      relations: [],
      assetIds: [],
    });
    const { entries } = generateBib(root, ["S-0003", "S-0004"]);
    const proceedings = entries.get("S-0003") as string;
    assert.match(proceedings, /^@inproceedings\{S-0003,/);
    assert.match(proceedings, /booktitle = \{Proceedings of Things\}/);
    assert.match(proceedings, /publisher = \{ACM\}/);
    const collected = entries.get("S-0004") as string;
    assert.match(collected, /^@incollection\{S-0004,/);
    assert.match(collected, /booktitle = \{The Big Book\}/);
  });

  it("a book writes its publisher and no journal", () => {
    put("sources", "S-0005", {
      title: "A book",
      workKind: "book",
      externalIds: [],
      keywordLabels: [],
      collectionIds: [],
    });
    put("versions", "V-0005", {
      sourceId: "S-0005",
      versionKind: "publication",
      issued: "2018",
      container: "A series",
      publisher: "Wiley",
      relations: [],
      assetIds: [],
    });
    const bib = generateBib(root, ["S-0005"]).bib;
    assert.match(bib, /publisher = \{Wiley\}/);
    assert.ok(!/journal|booktitle/.test(bib));
  });
});

describe("bib.check", () => {
  it("passes on the generated file and flags a hand edit", () => {
    const { bib } = generateBib(root, ["S-0001"]);
    assert.deepEqual(checkBib(root, ["S-0001"], bib), { ok: true, differences: [] });
    const edited = bib.replace("2021", "1999");
    const c = checkBib(root, ["S-0001"], edited);
    assert.equal(c.ok, false);
    assert.equal(c.differences[0]?.key, "S-0001");
  });

  it("flags an entry present in the file but not requested, and a requested one missing", () => {
    const { bib } = generateBib(root, ["S-0001"]);
    const extra = `${bib}\n@misc{Hand2020,\n  title = {typed by hand}\n}\n`;
    assert.deepEqual(
      checkBib(root, ["S-0001"], extra).differences.map((d) => [d.key, d.kind]),
      [["Hand2020", "unexpected"]],
    );
    assert.deepEqual(
      checkBib(root, ["S-0001"], "").differences.map((d) => [d.key, d.kind]),
      [["S-0001", "missing"]],
    );
  });
});

describe("cite placeholders", () => {
  it("resolves to a Pandoc citation and lists the keys used", async () => {
    const { renderManuscript } = await import("./index.js");
    const { FileLedger } = await import("@kinquiria/ledger");
    mkdirSync(join(root, "ledger"), { recursive: true });
    const r = await renderManuscript(
      new FileLedger(root),
      "See {{cite:S-0001}} and {{cite:S-9999}}.",
      { libraryRoot: root },
    );
    assert.equal(r.output, "See [@S-0001] and {{cite:S-9999}}.");
    assert.deepEqual(r.citations, ["S-0001"]);
    assert.deepEqual(
      r.problems.map((p) => p.code),
      ["source_unknown"],
    );
  });
});

describe("refs.bib generation, keyed by citation key", () => {
  it("writes the same entry content under the key given, ordered by key", () => {
    const keyed = generateKeyedBib([
      { libraryRoot: root, sourceId: "S-0001", key: "lovelace2021" },
    ]);
    assert.equal(
      keyed.bib,
      generateBib(root, ["S-0001"]).bib.replace("{S-0001,", "{lovelace2021,"),
    );
    assert.deepEqual([...keyed.entries.keys()], ["lovelace2021"]);
  });

  it("takes sources of several libraries that share a source id, and keeps one entry per key", () => {
    const other = join(tmpdir(), `m6b-other-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    mkdirSync(join(other, "library", "sources"), { recursive: true });
    mkdirSync(join(other, "library", "versions"), { recursive: true });
    try {
      writeFileSync(
        join(other, "library", "sources", "S-0001.json"),
        JSON.stringify({
          recordVersion: "library-record.v1",
          id: "S-0001",
          provenance: prov,
          title: "Another work",
          externalIds: [],
          keywordLabels: [],
          collectionIds: [],
        }),
      );
      const r = generateKeyedBib([
        { libraryRoot: other, sourceId: "S-0001", key: "b-key" },
        { libraryRoot: root, sourceId: "S-0001", key: "a-key" },
        { libraryRoot: root, sourceId: "S-0001", key: "a-key" },
        { libraryRoot: root, sourceId: "S-9999", key: "gone" },
      ]);
      assert.deepEqual([...r.entries.keys()], ["a-key", "b-key"]);
      assert.match(r.entries.get("a-key") as string, /Fatigue/);
      assert.match(r.entries.get("b-key") as string, /Another work/);
      assert.deepEqual(
        r.problems.map((p) => [p.sourceId, p.code]),
        [
          ["S-0001", "missing_field"],
          ["S-9999", "source_unknown"],
        ],
      );
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });
});
