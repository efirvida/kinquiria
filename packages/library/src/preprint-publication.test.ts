/**
 * Characterization: a preprint and its later publication, with different years and identifiers,
 * are not silently two works and not silently one. The publication goes pending against the
 * preprint (the reference client needs a year-plus-minus-one rule for this; the resolver's title
 * and author signals ignore the year, so it does not). No behaviour changed by this test.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { admitImport } from "./admission.js";
import { ingestBibtex } from "./bibtex.js";
import { loadCatalogState, loadLibraryState } from "./catalog.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "preprint-pub-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

async function add(importId: string, bib: string) {
  const ingested = ingestBibtex(bib);
  return admitImport({
    root,
    importId,
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(root),
    actor: { id: "agent-1" },
    ts: "2026-10-24T00:00:00.000Z",
  });
}

const PREPRINT =
  "@misc{pre,\n title = {Adaptive Mesh Refinement for Elliptic Problems},\n author = {Lovelace, A. and Babbage, C.},\n year = 2020,\n eprint = {2001.01234},\n archiveprefix = {arXiv}\n}\n";
const publication = (year: number) =>
  `@article{pub,\n title = {Adaptive mesh refinement for elliptic problems},\n author = {Lovelace, A. and Babbage, C.},\n year = ${year},\n doi = {10.1000/xyz}\n}\n`;

for (const year of [2021, 2024]) {
  it(`the publication of ${year} goes pending against the preprint of 2020 instead of becoming a second source`, async () => {
    await add("I-0001", PREPRINT);
    const outcome = await add("I-0002", publication(year));
    assert.equal(outcome.accepted, true);
    const { state } = loadCatalogState(root);
    assert.equal(state.sources.length, 1, "no second canonical source");
    assert.equal(
      state.pending.length,
      1,
      "the publication waits for a person to relate or separate them",
    );
  });
}

it("a different work with a different title is admitted, so the pending above came from the match and not from the second import", async () => {
  await add("I-0001", PREPRINT);
  await add(
    "I-0002",
    "@article{other,\n title = {Spectral methods on the sphere},\n author = {Noether, E.},\n year = 2021,\n doi = {10.1000/other}\n}\n",
  );
  assert.equal(loadCatalogState(root).state.sources.length, 2);
});
