import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  admitImport,
  hashText,
  type IngestedEntry,
  loadCatalogState,
  loadLibraryState,
} from "./index.js";

let root: string;
let n = 0;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "descriptors-normalize-"));
  n = 0;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const entry = (fields: Record<string, unknown>): IngestedEntry => ({
  position: 0,
  raw: JSON.stringify(fields),
  rawHash: hashText(JSON.stringify(fields)),
  fields: { title: "T", doi: "10.1000/abc", authors: ["A, B."], year: "2017", ...fields } as never,
  problems: [],
});
async function admit(fields: Record<string, unknown>) {
  n++;
  return admitImport({
    root,
    importId: `I-${String(n).padStart(4, "0")}`,
    format: "provider-json",
    adapterVersion: "x",
    payloadHash: hashText(`p${n}`),
    entries: [entry(fields)],
    state: loadLibraryState(root),
    actor: { id: "t" },
    ts: "2026-10-24T12:00:00Z",
    provider: `p${n}`,
  });
}

describe("descriptor values from a provider are normalized, not rejected", () => {
  it("lowercases and trims DOIs, strips a doi.org prefix, drops duplicates and values that are not DOIs", async () => {
    const out = await admit({
      referenceDois: [
        "10.1162/NECO.1997.9.8.1735",
        "https://doi.org/10.1000/ABC",
        "10.1162/neco.1997.9.8.1735",
        "not a doi",
        "",
      ],
      citedByDois: [" 10.1000/X "],
    });
    assert.equal(out.accepted, true, JSON.stringify(out.problems));
    const fields = loadCatalogState(root).state.descriptors[0]?.fields;
    assert.deepEqual(fields?.referenceDois, ["10.1000/abc", "10.1162/neco.1997.9.8.1735"]);
    assert.deepEqual(fields?.citedByDois, ["10.1000/x"]);
  });

  it("cuts oversized lists and strings to the record limits instead of failing the import", async () => {
    const many = Array.from({ length: 1500 }, (_, i) => `10.1000/r${i}`);
    const out = await admit({
      referenceDois: many,
      subjects: Array.from({ length: 300 }, (_, i) => `s${i}`),
      comments: "x".repeat(5000),
    });
    assert.equal(out.accepted, true, JSON.stringify(out.problems));
    const fields = loadCatalogState(root).state.descriptors[0]?.fields;
    assert.equal(fields?.referenceDois?.length, 1000);
    assert.equal(fields?.subjects?.length, 200);
    assert.equal(fields?.comments?.length, 2000);
  });

  it("drops a value of the wrong kind (a provider's number as text, a negative count) and keeps the rest", async () => {
    const out = await admit({ citations: -3, pageCount: 12, language: "en" });
    assert.equal(out.accepted, true, JSON.stringify(out.problems));
    const fields = loadCatalogState(root).state.descriptors[0]?.fields;
    assert.equal(fields?.citations, undefined);
    assert.equal(fields?.pageCount, 12);
    assert.equal(fields?.language, "en");
  });

  it("an entry whose only descriptor values are invalid creates no descriptor and does not fail", async () => {
    const out = await admit({ citations: -1, referenceDois: ["nope"] });
    assert.equal(out.accepted, true);
    assert.equal(loadCatalogState(root).state.descriptors.length, 0);
  });
});
