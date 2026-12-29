import assert from "node:assert/strict";
import { test } from "node:test";
import { plainWords } from "../src/renderer/ui/plain-words.ts";
import {
  addTerms,
  kindOf,
  ownTag,
  standingOf,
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
    { label: "S–N curve", count: 12, exact: true },
  ],
  themes: [{ label: "Fatigue life" }],
};

test("normal form folds case, accents, dashes and spacing", () => {
  assert.equal(plainWords("  S–N   Curve "), "s n curve");
  assert.equal(plainWords("s-n curve"), "s n curve");
  assert.equal(plainWords("Fatigué"), "fatigue");
});

test("a keyword is a tag however it is spelled; a term or a theme only as it is written, and the rest is free", () => {
  assert.equal(kindOf("Fatigue", suggestions), "vocabulary");
  assert.equal(kindOf("S–N curve", suggestions), "vocabulary");
  assert.deepEqual(standingOf("s-n curve", suggestions), { kind: "free", near: "S–N curve" });
  assert.deepEqual(standingOf("fatigue life", suggestions), { kind: "free", near: "Fatigue life" });
  assert.deepEqual(standingOf("block-order", suggestions), { kind: "free" });
  assert.deepEqual(
    tagsOf(["fatigue", "my own"], suggestions).map((tag) => tag.kind),
    ["vocabulary", "free"],
  );
});

test("a tag held by its id says what became of it, and only the person's own tags are offered", () => {
  const bound = {
    ...suggestions,
    bound: [
      { label: "Load ratio", state: "renamed" as const, now: "Stress ratio" },
      { label: "Bond line", state: "gone" as const },
    ],
  };
  assert.deepEqual(standingOf("Load ratio", bound), { kind: "vocabulary", now: "Stress ratio" });
  assert.deepEqual(standingOf("Bond line", bound), { kind: "gone" });
  assert.equal(ownTag(["fatigue", "s-n curve", "Bond line"], bound), "Bond line");
  assert.equal(ownTag(["fatigue", "s-n curve"], bound), undefined);
});

test("typed terms are split on commas and semicolons and never added twice by normal form", () => {
  const held = tagsOf(["fatigue"], suggestions);
  const next = addTerms(held, "S-N curve; my own, FATIGUE , ", suggestions);
  assert.deepEqual(
    next.map((tag) => tag.label),
    ["fatigue", "S-N curve", "my own"],
  );
  assert.equal(next[1]?.kind, "free");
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
