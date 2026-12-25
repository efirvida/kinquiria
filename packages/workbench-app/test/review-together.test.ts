import assert from "node:assert/strict";
import { test } from "node:test";
import type { Concern } from "../src/renderer/views/agent/review/review-model.ts";
import { together } from "../src/renderer/views/agent/review/together.ts";

const LINE = "We took logarithms of both and fitted a line to each group by least squares.";
const concern = (raisedBy: string, title: string, text = LINE, foundIn: string | null = "i1") =>
  ({
    id: `${raisedBy}-${title}`,
    raisedBy,
    title,
    pointsAt: { kind: "passage", text },
    ...(foundIn !== null && { foundIn }),
  }) as unknown as Concern;
const shape = (concerns: readonly Concern[], kind: "manuscript" | "claim" = "manuscript") =>
  together(concerns, kind).map((group) => group.map(({ raisedBy }) => raisedBy).join(""));

test("what different reviewers say of the same words goes together, also when one quotes less", () => {
  assert.deepEqual(
    shape([
      concern("a", "Species are treated as independent; no phylogeny"),
      concern("a", "The error of the mass is not in the fit"),
      concern("b", "Species are fitted as independent points", "fitted a line  to each group"),
      concern("c", "Species are treated as independent", "One exponent is not a law."),
    ]),
    ["ab", "a", "c"],
  );
});

test("the same words with another subject, one reviewer twice, or words that were not found stay apart", () => {
  assert.deepEqual(
    shape([
      concern("a", "The residuals are not shown"),
      concern("b", "Body temperature is missing"),
      concern("a", "The residuals have a trend"),
      concern("c", "The residuals are not shown", LINE, null),
    ]),
    ["a", "b", "a", "c"],
  );
});

test("in a claim, which is one sentence, one shared word is not enough", () => {
  const some = [
    concern("a", "The fatigue life has no interval"),
    concern("b", "The fatigue machine was not calibrated"),
    concern("c", "The interval of the fatigue life is missing"),
  ];
  assert.deepEqual(shape(some, "claim"), ["ac", "b"]);
  assert.deepEqual(shape(some), ["abc"]);
});
