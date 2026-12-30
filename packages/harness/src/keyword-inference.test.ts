import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { listKeywordAssertions } from "./keyword-assertions.js";
import {
  decideInferredKeyword,
  type InferenceSource,
  listInferredProposals,
  MAX_INFERENCE_BATCH,
  proposeInferredKeywords,
  readForInference,
} from "./keyword-inference.js";

const NOW = () => new Date("2026-10-31T10:00:00.000Z");
const MODEL = "claude-haiku-5-5";

const sources: InferenceSource[] = [
  {
    qualifiedRef: "thesis:S-1",
    title: "Debonding of scarf joints under fatigue",
    abstract: "We study cyclic loading of bonded joints and report the crack growth rate.",
    venue: "Composite Structures",
    subjects: ["Materials science"],
    keywords: [],
  },
  { qualifiedRef: "thesis:S-2", title: "Rainflow counting", subjects: [], keywords: ["Fatigue"] },
];

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kinf-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const good = {
  ref: "thesis:S-1",
  keywords: [{ label: "Crack growth", field: "abstract", quote: "crack growth rate" }],
};

describe("proposeInferredKeywords", () => {
  it("records a grounded proposal as pending, under the model, and writes no keyword", async () => {
    const out = await proposeInferredKeywords(root, { model: MODEL, items: [good] }, sources, NOW);
    assert.equal(out.recorded.length, 1);
    const [proposal] = listInferredProposals(root);
    assert.equal(proposal?.state, "pending");
    assert.equal(proposal?.origin, "agent");
    assert.equal(proposal?.field, "abstract");
    assert.equal(proposal?.model, MODEL);
    assert.deepEqual(listKeywordAssertions(root), []);
  });

  it("abstains when the agent offers nothing for a source", async () => {
    const out = await proposeInferredKeywords(
      root,
      { model: MODEL, items: [{ ref: "thesis:S-1", keywords: [] }] },
      sources,
      NOW,
    );
    assert.deepEqual(out.abstained, ["thesis:S-1"]);
    assert.deepEqual(listInferredProposals(root), []);
  });

  it("rejects an ungrounded proposal: quote absent from the cited field", async () => {
    const out = await proposeInferredKeywords(
      root,
      {
        model: MODEL,
        items: [
          {
            ref: "thesis:S-1",
            keywords: [{ label: "Corrosion", field: "abstract", quote: "salt spray corrosion" }],
          },
        ],
      },
      sources,
      NOW,
    );
    assert.equal(out.recorded.length, 0);
    assert.match(out.rejected[0]?.reason ?? "", /not in the abstract/);
    assert.deepEqual(listInferredProposals(root), []);
  });

  it("MUTATION: a proposal without evidence (no field or no quote) must fail", async () => {
    for (const keywords of [
      [{ label: "Crack growth", field: "abstract", quote: "" }],
      [{ label: "Crack growth", field: "", quote: "crack growth rate" }],
      [{ label: "Crack growth", field: "authors", quote: "crack growth rate" }],
      [{ label: "Crack growth", field: "keywords", quote: "Fatigue" }],
    ] as never[]) {
      const out = await proposeInferredKeywords(
        root,
        { model: MODEL, items: [{ ref: "thesis:S-1", keywords }] },
        sources,
        NOW,
      );
      assert.equal(out.recorded.length, 0);
      assert.equal(out.rejected.length, 1);
    }
    assert.deepEqual(listInferredProposals(root), []);
  });

  it("rejects a keyword the source already declares and a ref outside the library", async () => {
    const out = await proposeInferredKeywords(
      root,
      {
        model: MODEL,
        items: [
          {
            ref: "thesis:S-2",
            keywords: [{ label: "fatigue", field: "title", quote: "Rainflow" }],
          },
          { ref: "thesis:S-9", keywords: [{ label: "X", field: "title", quote: "X" }] },
        ],
      },
      sources,
      NOW,
    );
    assert.equal(out.recorded.length, 0);
    assert.equal(out.rejected.length, 2);
  });

  it("is idempotent for the same keyword and source", async () => {
    await proposeInferredKeywords(root, { model: MODEL, items: [good] }, sources, NOW);
    const again = await proposeInferredKeywords(
      root,
      { model: MODEL, items: [good] },
      sources,
      NOW,
    );
    assert.equal(again.recorded.length, 0);
    assert.equal(listInferredProposals(root).length, 1);
  });

  it("bounds a batch", async () => {
    const items = Array.from({ length: MAX_INFERENCE_BATCH + 1 }, () => good);
    await assert.rejects(
      proposeInferredKeywords(root, { model: MODEL, items }, sources, NOW),
      /at most/,
    );
  });

  it("requires a model", async () => {
    await assert.rejects(
      proposeInferredKeywords(root, { model: " ", items: [good] }, sources, NOW),
      /model/,
    );
  });
});

describe("decideInferredKeyword", () => {
  it("only a person's accept writes an inferred keyword, marked inferred, with its sources", async () => {
    await proposeInferredKeywords(root, { model: MODEL, items: [good] }, sources, NOW);
    await decideInferredKeyword(root, {
      normalForm: "crack growth",
      decision: "accept",
      by: "human:ana",
      ts: NOW().toISOString(),
    });
    const [assertion] = listKeywordAssertions(root);
    assert.equal(assertion?.origin, "inferred");
    assert.deepEqual(assertion?.refs, ["thesis:S-1"]);
    assert.equal(assertion?.model, MODEL);
    assert.equal(listInferredProposals(root)[0]?.state, "accepted");
    assert.match(readFileSync(join(root, "vocabulary/inferred.jsonl"), "utf8"), /proposed/);
  });

  it("reject keeps the line and writes nothing", async () => {
    await proposeInferredKeywords(root, { model: MODEL, items: [good] }, sources, NOW);
    await decideInferredKeyword(root, {
      normalForm: "crack growth",
      decision: "reject",
      by: "human:ana",
      ts: NOW().toISOString(),
    });
    assert.equal(listInferredProposals(root)[0]?.state, "rejected");
    // What a person rejected is not proposed again, and the source counts as read.
    const again = await proposeInferredKeywords(
      root,
      { model: MODEL, items: [good] },
      sources,
      NOW,
    );
    assert.deepEqual(again.recorded, []);
    assert.equal(listInferredProposals(root).length, 1);
    assert.deepEqual([...readForInference(root)], ["thesis:S-1"]);
    assert.deepEqual(listKeywordAssertions(root), []);
  });

  it("refuses a decision without a pending proposal or a person", async () => {
    await assert.rejects(
      decideInferredKeyword(root, { normalForm: "x", decision: "accept", by: "h", ts: "t" }),
      /no pending/,
    );
  });
});
