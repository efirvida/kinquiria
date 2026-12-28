import assert from "node:assert/strict";
import { it } from "node:test";
import {
  hoverParts,
  nameStart,
  partsOf,
  placeOf,
  symbolBefore,
} from "../src/renderer/viewers/text/lean/lean.ts";

it("finds the place of an offset", () => {
  assert.deepEqual(placeOf("ab\ncd", 0), { line: 1, column: 1 });
  assert.deepEqual(placeOf("ab\ncd", 4), { line: 2, column: 2 });
});
it("tells what is given from what is to be proved", () => {
  assert.deepEqual(partsOf("x : ℝ\n⊢ 0 < x"), { given: "x : ℝ\n", target: "⊢ 0 < x" });
  assert.deepEqual(partsOf("⊢ True"), { given: "", target: "⊢ True" });
});
it("writes the symbols by their names", () => {
  assert.deepEqual(symbolBefore("(x : \\R"), { length: 2, symbol: "ℝ" });
  assert.deepEqual(symbolBefore("\\forall"), { length: 7, symbol: "∀" });
  assert.equal(symbolBefore("\\sig")?.symbol, "σ");
  assert.equal(symbolBefore("x "), undefined);
  assert.equal(symbolBefore("\\nothing-is-named-so"), undefined);
});
it("completes after the last dot of a name", () => {
  assert.equal(nameStart("exact div_po"), 6);
  assert.equal(nameStart("exact Nat.ad"), 10);
});
it("reads what Lean says of a name", () => {
  assert.deepEqual(
    hoverParts(
      "```lean\ndiv_pos : 0 < a / b\n```\n***\nOf two.\n***\n*import Mathlib.Algebra.Order*",
    ),
    { states: "div_pos : 0 < a / b", about: "Of two." },
  );
});
