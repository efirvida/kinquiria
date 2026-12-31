import assert from "node:assert/strict";
import { test } from "node:test";
import { dashed } from "./dashed.js";

test("a name keeps its letters without their accents, and everything else is one dash", () => {
  assert.equal(dashed("Tasa metabólica", "x"), "tasa-metabolica");
  assert.equal(dashed("Ünï cödé!", "x"), "uni-code");
  assert.equal(dashed("Straße, Ærø & Łódź", "x"), "strasse-aero-lodz");
  assert.equal(dashed("  Wang and Li 2022, Figure 5 ", "x"), "wang-and-li-2022-figure-5");
  assert.equal(dashed("one two three", "x", 8), "one-two");
  assert.equal(dashed("代謝率", "project"), "project");
});
