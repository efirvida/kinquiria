import assert from "node:assert/strict";
import { test } from "node:test";
import { anchorOf, findPlace } from "./text-anchor.js";

const TEXT = `We tested 48 coupons at room temperature.

The mean life was long, and the scatter was large.
The joints failed in the adhesive in 41 of 48 cases.
`;
const on = (words: string, text = TEXT) => {
  const from = text.indexOf(words);
  return anchorOf(text, from, from + words.length);
};
const found = (text: string, anchor: ReturnType<typeof on>) => {
  const place = findPlace(text, anchor);
  return place && text.slice(place.from, place.to);
};

test("the words are found where they are, and after text before them moved them", () => {
  const anchor = on("The mean life was long");
  assert.deepEqual(findPlace(TEXT, anchor), { from: 43, to: 65, same: true });
  assert.equal(found(`A new paragraph.\n\n${TEXT}`, anchor), "The mean life was long");
});

test("a paragraph that is wrapped again keeps its place", () => {
  const text = TEXT.replace("The mean life was long, and", "The mean\nlife was  long,\nand");
  assert.equal(found(text, on("The mean life was long")), "The mean\nlife was  long");
});

test("words edited between the same surroundings are the place, and say they are not the same", () => {
  const text = TEXT.replace("The mean life was long", "The mean life was very long indeed");
  const place = findPlace(text, on("The mean life was long"));
  assert.equal(place?.same, false);
  assert.equal(text.slice(place?.from, place?.to), "The mean life was very long indeed");
});

test("a passage that is gone, or is something else now, lost its place", () => {
  const anchor = on("The mean life was long");
  assert.equal(
    findPlace(TEXT.replace("The mean life was long, and the scatter was large.\n", ""), anchor),
    undefined,
  );
  assert.equal(
    findPlace(TEXT.replace("The mean life was long", "Nothing broke"), anchor),
    undefined,
  );
  assert.equal(findPlace("", anchor), undefined);
});

test("a short word that is elsewhere without its surroundings is not the place", () => {
  const anchor = on("large");
  assert.equal(findPlace("A large hall.\n", anchor), undefined);
});

test("of the same words twice, the surroundings say which", () => {
  const text = "First the load was high here.\nThen the load was high there.\n";
  const second = anchorOf(text, text.lastIndexOf("the load"), text.lastIndexOf("the load") + 8);
  const moved = `Intro. ${text}`;
  assert.equal(findPlace(moved, second)?.from, moved.lastIndexOf("the load"));
});

test("two places that nothing tells apart are not guessed, unless one did not move", () => {
  const block = `${"x".repeat(250)} same words ${"y".repeat(250)}\n`;
  const text = block + block;
  const from = text.indexOf("same words");
  const anchor = anchorOf(text, from, from + 10);
  assert.equal(findPlace(text, anchor)?.from, from);
  assert.equal(findPlace(`moved ${text}`, anchor), undefined);
});

test("it is found at the very start and the very end of a text", () => {
  assert.equal(found(`${TEXT}More.\n`, on("We tested 48 coupons")), "We tested 48 coupons");
  assert.equal(found(`Before. ${TEXT}`, on("in 41 of 48 cases.")), "in 41 of 48 cases.");
});
