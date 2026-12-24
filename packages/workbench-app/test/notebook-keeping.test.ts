import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Keeping, keptState } from "../src/renderer/views/notebook/keeping.ts";

const keeping = (kept: number[], candidates: number[]) =>
  ({
    kept: kept.map((output) => ({ output })),
    candidates: candidates.map((output) => ({ output })),
    busy: false,
    onKeep: () => undefined,
  }) as unknown as Keeping;

describe("how an output stands", () => {
  it("can be kept, is kept, or changed since it was", () => {
    assert.equal(keptState(keeping([], [0]), 0), "no");
    assert.equal(keptState(keeping([0], []), 0), "kept");
    assert.equal(keptState(keeping([0], [0]), 0), "changed");
  });
  it("is told by its own place, and is not kept when nothing is known", () => {
    assert.equal(keptState(keeping([1], [0]), 0), "no");
    assert.equal(keptState(undefined, 0), "no");
  });
});
