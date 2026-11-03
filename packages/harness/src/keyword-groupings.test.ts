import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { proposeKeywordGroupings } from "./keyword-groupings.js";
import type { KeywordSource } from "./keyword-variants.js";
import { listConcepts } from "./vocabulary.js";
import { listVocabularyProposals } from "./vocabulary-proposals.js";

const NOW = () => new Date("2026-10-31T10:00:00.000Z");
const MODEL = "claude-haiku-5-5";
const sources: KeywordSource[] = [
  { qualifiedRef: "thesis:S-1", title: "A", keywords: ["FEM", "Fatigue"] },
  { qualifiedRef: "thesis:S-2", title: "B", keywords: ["finite element method"] },
  { qualifiedRef: "thesis:S-3", title: "C", keywords: ["Wind"] },
];
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kgrp-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const group = (outcomes: [string, string], extra = {}) => ({
  preferredLabel: "Finite element method",
  labels: ["FEM", "finite element method"],
  evidence: "FEM is the usual abbreviation of the finite element method.",
  packet: "titles only",
  probes: [
    { shownFirst: "FEM", outcome: outcomes[0] },
    { shownFirst: "finite element method", outcome: outcomes[1] },
  ],
  ...extra,
});
const run = (groups: unknown[]) =>
  proposeKeywordGroupings(root, { model: MODEL, groups: groups as never }, sources, NOW);

describe("proposeKeywordGroupings", () => {
  it("a stable same_concept becomes a pending agent proposal and binds nothing", async () => {
    const out = await run([group(["same_concept", "same_concept"])]);
    assert.equal(out.recorded.length, 1);
    const [p] = listVocabularyProposals(root);
    assert.equal(p?.origin, "agent");
    assert.equal(p?.state, "pending");
    assert.equal(p?.verdict, undefined);
    assert.equal(p?.model, MODEL);
    assert.deepEqual(listConcepts(root), []);
  });

  it("labels an order-dependent answer unstable", async () => {
    await run([group(["same_concept", "different"])]);
    assert.equal(listVocabularyProposals(root)[0]?.verdict, "unstable");
  });

  it("labels an abstention cannot-tell", async () => {
    await run([group(["cannot_tell", "same_concept"])]);
    assert.equal(listVocabularyProposals(root)[0]?.verdict, "cannot-tell");
  });

  it("a stable different is declined, not queued", async () => {
    const out = await run([group(["different", "different"])]);
    assert.equal(out.declined.length, 1);
    assert.deepEqual(listVocabularyProposals(root), []);
  });

  it("MUTATION: a group without evidence or without both orders fails", async () => {
    for (const bad of [
      group(["same_concept", "same_concept"], { evidence: " " }),
      group(["same_concept", "same_concept"], {
        probes: [{ shownFirst: "FEM", outcome: "same_concept" }],
      }),
      group(["same_concept", "same_concept"], {
        probes: [
          { shownFirst: "FEM", outcome: "same_concept" },
          { shownFirst: "FEM", outcome: "same_concept" },
        ],
      }),
    ]) {
      const out = await run([bad]);
      assert.equal(out.recorded.length, 0);
      assert.equal(out.rejected.length, 1);
    }
    assert.deepEqual(listVocabularyProposals(root), []);
  });

  it("rejects labels the library does not print", async () => {
    const out = await run([group(["same_concept", "same_concept"], { labels: ["FEM", "Nope"] })]);
    assert.match(out.rejected[0]?.reason ?? "", /not a keyword/);
  });

  it("bounds the number of groups", async () => {
    await assert.rejects(
      run(Array.from({ length: 31 }, () => group(["same_concept", "same_concept"]))),
      /at most/,
    );
  });
});
