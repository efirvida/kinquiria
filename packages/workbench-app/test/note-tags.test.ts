import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addTerms,
  kindOf,
  normalForm,
  suggest,
  tagsOf,
} from "../src/renderer/views/notes/note-tags.ts";

const suggestions = {
  used: [
    { label: "block-order", count: 2 },
    { label: "check-later", count: 5 },
  ],
  keywords: [
    { label: "fatigue", count: 31 },
    { label: "S–N curve", count: 12 },
  ],
  themes: [{ label: "Fatigue life" }],
};

test("normal form folds case, accents, dashes and spacing", () => {
  assert.equal(normalForm("  S–N   Curve "), "s n curve");
  assert.equal(normalForm("s-n curve"), "s n curve");
  assert.equal(normalForm("Fatigué"), "fatigue");
});

test("a tag spelled like a keyword or a theme is a vocabulary tag; anything else is free", () => {
  assert.equal(kindOf("Fatigue", suggestions), "vocabulary");
  assert.equal(kindOf("s-n curve", suggestions), "vocabulary");
  assert.equal(kindOf("fatigue life", suggestions), "vocabulary");
  assert.equal(kindOf("block-order", suggestions), "free");
  assert.deepEqual(
    tagsOf(["fatigue", "my own"], suggestions).map((tag) => tag.kind),
    ["vocabulary", "free"],
  );
});

test("typed terms are split on commas and semicolons and never added twice by normal form", () => {
  const held = tagsOf(["fatigue"], suggestions);
  const next = addTerms(held, "S-N curve; my own, FATIGUE , ", suggestions);
  assert.deepEqual(
    next.map((tag) => tag.label),
    ["fatigue", "S-N curve", "my own"],
  );
  assert.equal(next[1]?.kind, "vocabulary");
  assert.equal(next[2]?.kind, "free");
});

test("suggestions skip held tags, put prefix matches first and say how many more there are", () => {
  const held = tagsOf(["fatigue"], suggestions);
  const found = suggest(suggestions, held, "fat");
  assert.deepEqual(
    found.shown.map((item) => [item.group, item.label]),
    [["themes", "Fatigue life"]],
  );
  const all = suggest(suggestions, [], "");
  assert.deepEqual(
    all.shown.map((item) => item.label),
    ["check-later", "block-order", "fatigue", "S–N curve", "Fatigue life"],
  );
  assert.equal(all.more, 0);
});
