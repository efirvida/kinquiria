import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorState } from "prosemirror-state";
import {
  findPlugin,
  foundIn,
  lookFor,
  lookNext,
} from "../src/renderer/viewers/markdown/page/find.ts";
import { docOfPage, readPage } from "../src/renderer/viewers/markdown/page/page-text.ts";

const looking = (text: string, query: string) => {
  const state = EditorState.create({ doc: docOfPage(readPage(text)), plugins: [findPlugin()] });
  return state.apply(lookFor(state, query));
};
const words = (state: EditorState) =>
  state.doc.textBetween(state.selection.from, state.selection.to, " ", " ");

test("a phrase is found where the line of the source ends in the middle of it", () => {
  for (const text of ["The fatigue\nlife of joints\n", "The fatigue  \nlife of joints\n"]) {
    const state = looking(text, "fatigue life");
    assert.equal(foundIn(state).hits.length, 1);
    assert.equal(words(state), "fatigue life");
  }
  assert.equal(foundIn(looking("The $S$ life\n", "The life")).hits.length, 0);
});

test("the finds follow what is written, and only those around the one that is shown are marked", () => {
  let state = looking("one step\n\ntwo steps\n", "step");
  state = state.apply(lookNext(state, 1));
  assert.deepEqual([foundIn(state).at, words(state)], [1, "step"]);
  state = state.apply(state.tr.insertText("step ", 1));
  assert.equal(foundIn(state).hits.length, 3);
  const many = looking(`${"e ".repeat(5000)}\n`, "e");
  assert.equal(foundIn(many).hits.length, 5000);
  const marks = many.plugins[0]?.props.decorations?.call(many.plugins[0], many);
  assert.equal(
    marks !== null && marks !== undefined && "find" in marks && marks.find().length,
    1000,
  );
});
