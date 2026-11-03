/** ADR-0038: every vocabulary store keeps its files inside the library root it is given, and two roots never mix. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { listKeywordAssertions, recordManualKeyword } from "./keyword-assertions.js";
import { bindForms, listConcepts } from "./vocabulary.js";
import { listVocabularyProposals, proposeSameConcept } from "./vocabulary-proposals.js";
import { readTaxonomy, saveTheme } from "./vocabulary-taxonomy.js";

const ts = "2026-10-30T10:00:00.000Z";
const by = "human:ada";

function libraries(t: { after(fn: () => void): void }) {
  const base = mkdtempSync(join(tmpdir(), "library-vocabulary-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const a = join(base, "a");
  const b = join(base, "b");
  mkdirSync(a);
  mkdirSync(b);
  return { base, a, b };
}

describe("a library's vocabulary lives under <library root>/vocabulary", () => {
  it("keeps preferred terms, proposals, the taxonomy and written keywords in the root it is given", async (t) => {
    const { base, a } = libraries(t);
    await bindForms(a, {
      preferredLabel: "FEM",
      forms: ["fem", "finite element"],
      approvedBy: by,
      ts,
    });
    await proposeSameConcept(a, {
      forms: ["glass fibre", "glass fiber"],
      preferredLabel: "Glass fibre",
      origin: "normal-form-variant",
      evidence: "one letter apart",
      proposedBy: "procedure:test",
      ts,
    });
    await saveTheme(a, {
      theme: { id: "loading", label: "Loading", definition: "d", includes: [], excludes: [] },
      approvedBy: by,
      ts,
    });
    await recordManualKeyword(a, { label: "Damage tolerance", refs: [], by, ts });
    for (const file of ["concepts", "proposals", "taxonomy", "assertions"])
      assert.equal(existsSync(join(a, "vocabulary", `${file}.jsonl`)), true, file);
    assert.equal(existsSync(join(base, "vocabulary")), false);
    assert.equal(existsSync(join(a, "keywords")), false);
  });

  it("keeps two libraries apart", async (t) => {
    const { a, b } = libraries(t);
    await bindForms(a, { preferredLabel: "A", forms: ["a1", "a2"], approvedBy: by, ts });
    await bindForms(b, { preferredLabel: "B", forms: ["b1", "b2"], approvedBy: by, ts });
    await recordManualKeyword(a, { label: "Only in a", refs: [], by, ts });
    await proposeSameConcept(b, {
      forms: ["x", "y"],
      preferredLabel: "X",
      origin: "acronym",
      evidence: "e",
      proposedBy: "procedure:test",
      ts,
    });
    await saveTheme(b, {
      theme: { id: "t", label: "T", definition: "d", includes: [], excludes: [] },
      approvedBy: by,
      ts,
    });
    assert.deepEqual(
      listConcepts(a).map((c) => c.preferredLabel),
      ["A"],
    );
    assert.deepEqual(
      listConcepts(b).map((c) => c.preferredLabel),
      ["B"],
    );
    assert.deepEqual(
      listKeywordAssertions(a).map((k) => k.form),
      ["only in a"],
    );
    assert.deepEqual(listKeywordAssertions(b), []);
    assert.equal(listVocabularyProposals(a).length, 0);
    assert.equal(listVocabularyProposals(b).length, 1);
    assert.deepEqual(readTaxonomy(a).themes, []);
    assert.equal(
      readTaxonomy(b).themes.some((theme) => !theme.reserved),
      true,
    );
  });
});
