import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ClaimRecord } from "./index.js";

/**
 * Contract pin for the ADR-0001 amendment: a claim may declare its reading
 * scope, so that support and refutation are judged against the same reading.
 * Compile-time: adding `scope` here fails while the field is absent from
 * `ClaimRecord` (excess property check).
 */
const scoped: ClaimRecord = {
  id: "C-0001",
  text: "The MITC3+ shell element has three nodes.",
  questionIds: ["Q-0001"],
  scope: "effective three-node interpolation after static condensation",
};

const unscoped: ClaimRecord = {
  id: "C-0002",
  text: "The element passes the patch test.",
  questionIds: ["Q-0001"],
};

describe("ClaimRecord declared scope (ADR-0001 amendment)", () => {
  it("accepts an optional declared scope", () => {
    assert.equal(typeof scoped.scope, "string");
    assert.equal(unscoped.scope, undefined);
  });
});
