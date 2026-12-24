import assert from "node:assert/strict";
import { test } from "node:test";
import { likeliest } from "../src/renderer/views/library/merge.ts";

const rows = [
  { title: "Fatigue of welds", firstAuthor: "Lovelace, A." },
  { title: "Stiffness degradation model for glass fibre joints", firstAuthor: "C. Okonkwo" },
  { title: "A stiffness-degradation model for joints", firstAuthor: "Haverkamp, J." },
];
const reference = {
  title: "A stiffness-degradation model for glass-fibre joints",
  author: "Okonkwo, C.",
};

test("the references most like one come first, and the ones with nothing in common are not offered", () => {
  assert.deepEqual(
    likeliest(reference, rows, false).map(({ title, sameAuthor }) => [title, sameAuthor]),
    [
      [rows[1]?.title, true],
      [rows[2]?.title, false],
    ],
  );
});

test("what a person searched for is all offered, and a reference with no author is like nobody", () => {
  assert.equal(likeliest(reference, rows, true).length, 3);
  assert.ok(likeliest({ title: "Welds" }, rows, true).every(({ sameAuthor }) => !sameAuthor));
});
