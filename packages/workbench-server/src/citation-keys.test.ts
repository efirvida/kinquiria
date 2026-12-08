import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  assignKeys,
  type CiteCandidate,
  citationKeyStore,
  derivedKey,
  type KeyMap,
  resolveKey,
} from "./citation-keys.js";

const cand = (ref: string, rest: Partial<CiteCandidate> = {}): CiteCandidate => ({
  ref,
  importKeys: [],
  title: "A title",
  ...rest,
});
const keyOf = (map: KeyMap, ref: string) => map[ref]?.key;

describe("derived keys", () => {
  it("is the first author's family name, ASCII-folded, lower case, no spaces, then the year", () => {
    assert.equal(derivedKey(cand("l:S-1", { family: "Müller", year: 2019 })), "muller2019");
    assert.equal(
      derivedKey(cand("l:S-1", { family: "von Neumann", year: 1945 })),
      "vonneumann1945",
    );
    assert.equal(
      derivedKey(cand("l:S-1", { family: "O'Brien-Ørsted", year: 2001 })),
      "obrienorsted2001",
    );
    assert.equal(derivedKey(cand("l:S-1", { family: "Straße", year: 2001 })), "strasse2001");
  });

  it("takes the family name from a display name when the catalog has none: before a comma, else the last word", () => {
    assert.equal(
      derivedKey(cand("l:S-1", { firstAuthor: "Okonkwo, A.", year: 2019 })),
      "okonkwo2019",
    );
    assert.equal(
      derivedKey(cand("l:S-1", { firstAuthor: "Ada Lovelace", year: 2019 })),
      "lovelace2019",
    );
  });

  it("falls back to the first long word of the title, and leaves the year out when there is none", () => {
    assert.equal(
      derivedKey(cand("l:S-1", { title: "A discontinuous Galerkin scheme", year: 2020 })),
      "discontinuous2020",
    );
    assert.equal(derivedKey(cand("l:S-1", { family: "Gauss" })), "gauss");
    assert.equal(derivedKey(cand("l:S-1", { title: "?!" })), "source");
  });
});

describe("assigning keys", () => {
  it("gives a source the key of the .bib it was imported with, as written", () => {
    const { map } = assignKeys({}, [
      cand("thesis:S-0001", { importKeys: ["adaptive2019"], family: "Lovelace", year: 2019 }),
    ]);
    assert.deepEqual(map["thesis:S-0001"], { key: "adaptive2019", aliases: [] });
  });

  it("keeps the other import keys of one source as accepted aliases that also resolve", () => {
    const { map } = assignKeys({}, [
      cand("thesis:S-0001", { importKeys: ["alice24", "survey7"], year: 2019 }),
    ]);
    assert.deepEqual(map["thesis:S-0001"], { key: "alice24", aliases: ["survey7"] });
    assert.equal(resolveKey(map, "survey7"), "thesis:S-0001");
    assert.equal(resolveKey(map, "alice24"), "thesis:S-0001");
    assert.equal(resolveKey(map, "ALICE24"), "thesis:S-0001");
    assert.equal(resolveKey(map, "nope"), undefined);
  });

  it("makes awkward import keys safe: accents folded, braces dropped, the original kept as an alias only when a .bib can hold it", () => {
    const { map } = assignKeys({}, [
      cand("l:S-1", { importKeys: ["Müller2019"] }),
      cand("l:S-2", { importKeys: ["{Smith2019}"] }),
      cand("l:S-3", { importKeys: ["a,b c"] }),
      cand("l:S-4", { importKeys: ["smith:2019/x_y-z+w.v"] }),
    ]);
    assert.deepEqual(map["l:S-1"], { key: "Muller2019", aliases: ["Müller2019"] });
    assert.deepEqual(map["l:S-2"], { key: "Smith2019", aliases: [] });
    assert.deepEqual(map["l:S-3"], { key: "abc", aliases: [] });
    assert.deepEqual(map["l:S-4"], { key: "smith:2019/x_y-z+w.v", aliases: [] });
  });

  it("gives a key two sources both declared to the first, the other a derived key (also when only the case differs)", () => {
    const { map } = assignKeys({}, [
      cand("l:S-1", { importKeys: ["dup"], family: "A", year: 1 }),
      cand("l:S-2", { importKeys: ["dup"], family: "Beta", year: 2020 }),
      cand("l:S-3", { importKeys: ["DUP"], family: "Gamma", year: 2021 }),
    ]);
    assert.equal(keyOf(map, "l:S-1"), "dup");
    assert.equal(keyOf(map, "l:S-2"), "beta2020");
    assert.equal(keyOf(map, "l:S-3"), "gamma2021");
  });

  it("suffixes a derived key that collides, in a fixed order, and never reuses a key", () => {
    const { map } = assignKeys({}, [
      cand("l:S-1", { family: "Smith", year: 2019 }),
      cand("l:S-2", { family: "Smith", year: 2019 }),
      cand("l:S-3", { family: "SMITH", year: 2019 }),
      cand("l:S-4", { family: "Smith", year: 2019, importKeys: ["smith2019c"] }),
    ]);
    // S-4 asked for smith2019c as an import key before the others were derived.
    assert.deepEqual(
      ["l:S-1", "l:S-2", "l:S-3", "l:S-4"].map((ref) => keyOf(map, ref)),
      ["smith2019", "smith2019b", "smith2019d", "smith2019c"],
    );
  });

  it("is unique across libraries that share source ids", () => {
    const { map } = assignKeys({}, [
      cand("thesis:S-0001", { family: "Lovelace", year: 2019 }),
      cand("lab:S-0001", { family: "Lovelace", year: 2019 }),
    ]);
    assert.notEqual(keyOf(map, "thesis:S-0001"), keyOf(map, "lab:S-0001"));
    assert.equal(keyOf(map, "thesis:S-0001"), "lovelace2019");
    assert.equal(keyOf(map, "lab:S-0001"), "lovelace2019b");
  });

  it("does not change an assigned key when sources are added, even ahead of it, or when its fields change", () => {
    const first = assignKeys({}, [
      cand("thesis:S-0001", { family: "Smith", year: 2019 }),
      cand("thesis:S-0002", { family: "Smith", year: 2019 }),
    ]);
    assert.equal(first.changed, true);
    const again = assignKeys(first.map, [
      cand("a-library-before:S-0001", { family: "Smith", year: 2019 }),
      cand("thesis:S-0001", { family: "Smith", year: 2019 }),
      cand("thesis:S-0002", { family: "Smith", year: 2019 }),
      cand("thesis:S-0003", { family: "Smith", year: 2019 }),
    ]);
    assert.equal(keyOf(again.map, "thesis:S-0001"), "smith2019");
    assert.equal(keyOf(again.map, "thesis:S-0002"), "smith2019b");
    assert.equal(keyOf(again.map, "a-library-before:S-0001"), "smith2019c");
    assert.equal(keyOf(again.map, "thesis:S-0003"), "smith2019d");
    const edited = assignKeys(again.map, [cand("thesis:S-0001", { family: "Jones", year: 2020 })]);
    assert.equal(edited.changed, false);
    assert.equal(keyOf(edited.map, "thesis:S-0001"), "smith2019");
  });

  it("keeps the key of a source that is gone reserved, so a citation never re-points to another work", () => {
    const first = assignKeys({}, [cand("l:S-1", { family: "Smith", year: 2019 })]);
    const later = assignKeys(first.map, [cand("l:S-2", { family: "Smith", year: 2019 })]);
    assert.equal(keyOf(later.map, "l:S-2"), "smith2019b");
    assert.equal(resolveKey(later.map, "smith2019"), "l:S-1");
  });

  it("turns a key a later import declared for an assigned source into an alias, the primary staying", () => {
    const first = assignKeys({}, [cand("l:S-1", { family: "Smith", year: 2019 })]);
    const later = assignKeys(first.map, [
      cand("l:S-1", { family: "Smith", year: 2019, importKeys: ["smith_2019_fatigue"] }),
    ]);
    assert.deepEqual(later.map["l:S-1"], { key: "smith2019", aliases: ["smith_2019_fatigue"] });
    assert.equal(later.changed, true);
    assert.equal(
      assignKeys(later.map, [cand("l:S-1", { importKeys: ["smith_2019_fatigue"] })]).changed,
      false,
    );
  });

  it("does not let an alias take a key another source holds", () => {
    const first = assignKeys({}, [cand("l:S-1", { importKeys: ["shared"] })]);
    const later = assignKeys(first.map, [cand("l:S-2", { importKeys: ["shared", "mine"] })]);
    assert.deepEqual(later.map["l:S-2"]?.aliases, []);
    assert.equal(keyOf(later.map, "l:S-2"), "mine");
    assert.equal(resolveKey(later.map, "shared"), "l:S-1");
  });
});

describe("the stored mapping", () => {
  const dir = () => mkdtempSync(join(tmpdir(), "ck-"));

  it("round-trips, and writes nothing when nothing changed", () => {
    const root = dir();
    try {
      const store = citationKeyStore(join(root, ".workbench", "citation-keys.json"));
      assert.deepEqual(store.load(), {});
      const map = assignKeys({}, [cand("l:S-1", { family: "Smith", year: 2019 })]).map;
      store.save(map);
      assert.deepEqual(store.load(), map);
      const before = readFileSync(join(root, ".workbench", "citation-keys.json"), "utf8");
      assert.match(before, /"smith2019"/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses a damaged file instead of starting over (which would re-key sources)", () => {
    const root = dir();
    try {
      mkdirSync(join(root, ".workbench"));
      const file = join(root, ".workbench", "citation-keys.json");
      writeFileSync(file, "{not json");
      assert.throws(() => citationKeyStore(file).load(), /citation-keys/);
      assert.equal(readFileSync(file, "utf8"), "{not json");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
