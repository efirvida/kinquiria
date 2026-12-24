import assert from "node:assert/strict";
import { test } from "node:test";
import { anchorOf } from "./text-anchor.js";
import {
  changesBetween,
  offsetWith,
  offsetWithout,
  placeOfReplacement,
  replacementOf,
  withEdits,
} from "./text-changes.js";

const TEXT = "Joints fail by cumulative damage.\nWe tested 48 coupons.\nThe mean life was long.\n";

test("the changes of a text are whole words, and give the new text back", () => {
  const after = TEXT.replace("fail", "failed").replace("was long", "rose markedly");
  const changes = changesBetween(TEXT, after);
  assert.deepEqual(
    changes.map((c) => [TEXT.slice(c.from, c.to), c.text]),
    [
      ["fail", "failed"],
      ["was long", "rose markedly"],
    ],
  );
  assert.equal(withEdits(TEXT, changes), after);
  assert.deepEqual(changesBetween(TEXT, TEXT), []);
});

test("changes with a couple of words between them are one; on two lines they are two", () => {
  assert.equal(changesBetween("one two three four", "1 two three 4").length, 1);
  assert.equal(changesBetween("one two three five four", "1 two three five 4").length, 2);
  assert.equal(changesBetween("one\nfour", "1\n4").length, 2);
});

test("random edits are always given back", () => {
  const words = ["a", "b", " ", "\n", "c", "."];
  let seed = 7;
  const next = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const text = () => Array.from({ length: next(30) }, () => words[next(words.length)]).join("");
  for (let i = 0; i < 500; i++) {
    const [a, b] = [text(), text()];
    assert.equal(withEdits(a, changesBetween(a, b)), b, JSON.stringify([a, b]));
  }
});

test("something added keeps the word before it, so that there are words to find", () => {
  const after = TEXT.replace("48 coupons", "48 steel coupons");
  const [edit] = changesBetween(TEXT, after);
  assert.ok(edit);
  const suggestion = replacementOf(TEXT, edit);
  assert.ok(suggestion);
  assert.notEqual(suggestion.change.quote.trim(), "");
  const place = placeOfReplacement(TEXT, suggestion.change, suggestion.anchor);
  assert.ok(place);
  assert.equal(withEdits(TEXT, [{ ...place, text: suggestion.change.replacement }]), after);
  assert.equal(replacementOf("", { from: 0, to: 0, text: "x" }), undefined);
});

test("a suggestion is placed on its exact words only", () => {
  const change = { quote: "was long", prefix: "life ", suffix: ".", replacement: "rose" };
  const from = TEXT.indexOf("was long");
  const anchor = anchorOf(TEXT, from, from + 8);
  assert.deepEqual(placeOfReplacement(TEXT, change, undefined), { from, to: from + 8 });
  const moved = `New first line.\n${TEXT}`;
  assert.deepEqual(placeOfReplacement(moved, change, anchor), { from: from + 16, to: from + 24 });
  assert.equal(
    placeOfReplacement(TEXT.replace("was long", "was  long"), change, anchor),
    undefined,
  );
  assert.equal(
    placeOfReplacement(TEXT.replace("was long", "was short"), change, anchor),
    undefined,
  );
  assert.equal(
    placeOfReplacement(
      "a b a",
      { quote: "a", prefix: "", suffix: "", replacement: "c" },
      undefined,
    ),
    undefined,
  );
});

test("something taken away keeps the word before it, so that it is known once it is accepted", () => {
  const [edit] = changesBetween(TEXT, TEXT.replace(" cumulative", ""));
  assert.ok(edit);
  const kept = replacementOf(TEXT, edit);
  assert.notEqual(kept?.change.replacement.trim(), "");
});

test("a place is followed into the text with the edits, and back", () => {
  const after = TEXT.replace("fail", "failed").replace("48 coupons", "coupons");
  const edits = changesBetween(TEXT, after);
  for (const words of ["Joints", "cumulative", "The mean life", "long"]) {
    const from = TEXT.indexOf(words);
    assert.equal(offsetWith(edits, from), after.indexOf(words), words);
    assert.equal(offsetWithout(edits, after.indexOf(words))[0], from, words);
  }
  const [from, to] = offsetWithout(edits, after.indexOf("failed") + 3);
  assert.equal(TEXT.slice(from, to), "fail");
});
