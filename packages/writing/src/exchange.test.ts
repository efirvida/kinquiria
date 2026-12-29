import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { ingestBibtex, ingestCslJson, ingestRis } from "@kinquiria/library";
import { exportReferences, type KeyedReference } from "./index.js";

const provenance = { importId: "IMP-1", origin: "test" };
let root: string;
const put = (kind: string, id: string, record: object) => {
  mkdirSync(join(root, "library", kind), { recursive: true });
  writeFileSync(
    join(root, "library", kind, `${id}.json`),
    JSON.stringify({ recordVersion: "library-record.v1", id, provenance, ...record }),
  );
};
const reference = (sourceId: string, key: string, keywords: string[] = []): KeyedReference => ({
  libraryRoot: root,
  sourceId,
  key,
  keywords,
});

before(() => {
  root = mkdtempSync(join(tmpdir(), "kq-exchange-"));
  put("sources", "S-0001", {
    title: "Fatigue of bonded joints",
    workKind: "article",
    externalIds: [{ scheme: "doi", value: "10.1000/xyz", origin: "test" }],
    keywordLabels: [],
    collectionIds: [],
  });
  put("versions", "V-0001", {
    sourceId: "S-0001",
    versionKind: "publication",
    issued: "2021-05-03",
    container: "Journal of Joints",
    volume: "12",
    pages: "101-120",
    abstract: "Two lines\nof an abstract.",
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
  put("authorships", "AS-0001", {
    sourceVersionId: "V-0001",
    authorId: "A-0001",
    position: 1,
    role: "author",
  });
  put("sources", "S-0002", {
    title: "A bare work",
    externalIds: [],
    keywordLabels: [],
    collectionIds: [],
  });
});
after(() => rmSync(root, { recursive: true, force: true }));

describe("references as a file of another reference manager", () => {
  const readers = { bibtex: ingestBibtex, ris: ingestRis, csl: ingestCslJson };
  for (const format of ["bibtex", "ris", "csl"] as const)
    it(`${format} comes back with the same fields when it is imported`, () => {
      const { text, count } = exportReferences(
        [reference("S-0001", "lovelace2021", ["fatigue", "adhesives"]), reference("S-0002", "b")],
        format,
      );
      assert.equal(count, 2);
      const { entries, problems } = readers[format](text);
      assert.deepEqual(problems, []);
      const [first, second] = entries;
      assert.equal(first?.key, "lovelace2021");
      const { fields } = first as NonNullable<typeof first>;
      assert.equal(fields.title, "Fatigue of bonded joints");
      assert.deepEqual(fields.authors, ["Lovelace, Ada"]);
      assert.equal(fields.year, "2021");
      assert.equal(fields.container, "Journal of Joints");
      assert.equal(fields.volume, "12");
      assert.equal(fields.pages?.replace("--", "-"), "101-120");
      assert.equal(fields.doi, "10.1000/xyz");
      assert.deepEqual(fields.keywords, ["fatigue", "adhesives"]);
      assert.equal(fields.abstract?.replace(/\s+/g, " "), "Two lines of an abstract.");
      assert.equal(second?.key, "b");
      assert.equal(second?.fields.title, "A bare work");
      assert.equal(second?.fields.year, undefined);
    });

  it("a reference that the library does not hold is left out and not counted", () => {
    assert.deepEqual(exportReferences([reference("S-9999", "gone")], "ris"), {
      text: "",
      count: 0,
    });
  });
});
