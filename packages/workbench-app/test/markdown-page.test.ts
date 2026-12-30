import assert from "node:assert/strict";
import { test } from "node:test";
import type { Node } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import {
  changedPage,
  docOfPage,
  type PageText,
  readPage,
  sameNodes,
  textOfPage,
  withEnds,
} from "../src/renderer/viewers/markdown/page/page-text.ts";
import { pageSchema } from "../src/renderer/viewers/markdown/page/schema.ts";

const FILE = `---
title: Protocol
tags: [fatigue]
---

Test protocol
=============

For *bonded* coupons under __variable__ loading,
see [[Loading frame]] and [the site](https://example.org/a_b "Site").
Peak load $P_{max}$ and the note[^1].

* one item
* two items
    with a line under it

+ [ ] to do
+ [x] done

3) third
4) fourth

| Block | Cycles |   Peak, MPa |
|:------|-------:|:-----------:|
| A     | 5 000  | 38          |
| B | 1 200 | 46 |

~~~python
x = 1
~~~

$$
E = mc^2
$$

<div align="center">html</div>

> A quote
> of two lines

***

Last line with a break  
and its end.

[^1]: The note.

[ref]: https://example.org
`;

const at = (doc: Node, words: string): number => {
  let found = -1;
  doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text?.includes(words))
      found = pos + node.text.indexOf(words);
  });
  assert.notEqual(found, -1, `“${words}” is on the page`);
  return found;
};
const stateOf = (page: PageText) => EditorState.create({ doc: docOfPage(page) });
/** The file after `words` are changed for `other` on its page. */
function typed(file: string, words: string, other: string): string {
  const page = readPage(file);
  const state = stateOf(page);
  const from = at(state.doc, words);
  const tr =
    other === ""
      ? state.tr.delete(from, from + words.length)
      : state.tr.insertText(other, from, from + words.length);
  return withEnds(file, textOfPage(changedPage(page, tr.doc, page.blocks)));
}

test("a file that is not touched is the same, byte by byte", () => {
  for (const file of [
    FILE,
    FILE.replaceAll("\n", "\r\n"),
    "",
    "\n\n",
    "one",
    "\n\n  one\n\n\n\ntwo  \n\n\n",
    "---\n",
    "---\na: 1\n---",
    "\t code\n",
    "- a\n\n\n- b\n",
    "# \n\n#\n",
  ])
    assert.equal(withEnds(file, textOfPage(readPage(file))), file);
});

test("a change touches the lines it is in and no other", () => {
  for (const [words, other] of [
    ["coupons", "joints"],
    ["two items", "2 items"],
    ["done", "finished"],
    ["fourth", "the fourth"],
    ["1 200", "1 300"],
    ["x = 1", "x = 2"],
    ["A quote", "The quote"],
    ["Last line", "Final line"],
  ] as const) {
    const now = typed(FILE, words, other).split("\n");
    const was = FILE.split("\n");
    assert.equal(now.length, was.length, words);
    const changed = was.flatMap((line, n) => (line === now[n] ? [] : [n]));
    assert.equal(changed.length, 1, `${words}: ${changed.map((n) => now[n]).join(" | ")}`);
    const n = changed[0] as number;
    assert.ok(was[n]?.includes(words) && now[n]?.includes(other), now[n]);
  }
});

test("a list that starts some spaces inside its line stays there", () => {
  const file = "Title:\n\n  * one\n  * two\n    * three\n  * four\n";
  assert.equal(typed(file, "one", "1"), file.replace("one", "1"));
  assert.equal(typed(file, "three", "3"), file.replace("three", "3"));
});

test("a title with a line under it keeps it, as long as its words", () => {
  assert.equal(typed("One\n===\n\ntwo\n", "One", "Another"), "Another\n=======\n\ntwo\n");
});

test("the ends of line of the file are kept in what is written new", () => {
  const file = "one\r\n\r\ntwo\r\n";
  assert.equal(typed(file, "two", "three"), "one\r\n\r\nthree\r\n");
  // A file that has the two keeps each where it is.
  assert.equal(typed("one\n\ntwo\r\n\r\nend", "two", "2"), "one\n\n2\r\n\r\nend");
});

test("what the page cannot write is kept as it is, as one piece", () => {
  const pieces = readPage(FILE)
    .blocks.filter(({ node }) => node.type.name === "piece")
    .map(({ source }) => source.split("\n")[0]);
  assert.deepEqual(pieces, [
    "---",
    "$$",
    '<div align="center">html</div>',
    "[^1]: The note.",
    "[ref]: https://example.org",
  ]);
});

test("a new block takes the manner of the file, and one that is taken out leaves no hole", () => {
  const file = "# Title\n\n* one\n* two\n\nend\n";
  const page = readPage(file);
  const { nodes } = pageSchema;
  const state = stateOf(page);
  const list = nodes.bullet_list.create(null, [
    nodes.list_item.create(null, nodes.paragraph.create(null, pageSchema.text("new"))),
  ]);
  const added = changedPage(page, state.tr.insert(state.doc.content.size, list).doc);
  assert.equal(textOfPage(added), "# Title\n\n* one\n* two\n\nend\n\n* new\n");
  const second = state.doc.child(0).nodeSize;
  const gone = changedPage(page, state.tr.delete(second, second + state.doc.child(1).nodeSize).doc);
  assert.equal(textOfPage(gone), "# Title\n\nend\n");
  const first = changedPage(page, state.tr.delete(0, second).doc);
  assert.equal(textOfPage(first), "* one\n* two\n\nend\n");
});

test("an empty paragraph is not in the file until it has words", () => {
  const page = readPage("one\n\ntwo\n");
  const state = stateOf(page);
  const with3 = state.tr.insert(state.doc.child(0).nodeSize, pageSchema.nodes.paragraph.create());
  const empty = changedPage(page, with3.doc);
  assert.equal(textOfPage(empty), "one\n\ntwo\n");
  const full = changedPage(empty, with3.insertText("new", state.doc.child(0).nodeSize + 1).doc);
  assert.equal(textOfPage(full), "one\n\nnew\n\ntwo\n");
});

test("undoing a change gives back the text as it was written", () => {
  const page = readPage(FILE);
  const state = stateOf(page);
  const from = at(state.doc, "coupons");
  const there = state.tr.insertText("x", from);
  const changed = changedPage(page, there.doc, page.blocks);
  const back = changedPage(changed, there.delete(from, from + 1).doc, page.blocks);
  assert.equal(textOfPage(back), FILE);
});

test("signs that would be read as Markdown are written so that they are words", () => {
  const page = readPage("one\n");
  for (const words of [
    "*not stressed*",
    "# no heading",
    "1. no list",
    "a_b_c",
    "[x](y)",
    "<b>",
    "from $5 to $6",
    "costs $5",
  ]) {
    const { doc } = stateOf(page).tr.insertText(words, 1, 4);
    const text = textOfPage(changedPage(page, doc));
    assert.equal(readPage(text).blocks[0]?.node.textContent, words, text);
    assert.equal(readPage(text).blocks[0]?.node.type.name, "paragraph", text);
  }
});

test("a sign of money is written as it is where it opens no formula", () => {
  assert.equal(typed("one\n", "one", "costs $5"), "costs $5\n");
});

test("a text changed beside the page keeps the blocks that are the same", () => {
  const page = readPage("one\n\ntwo\n\nthree\n");
  const next = sameNodes(page, readPage("one\n\n2\n\nthree\n"));
  assert.equal(next.blocks[0]?.node, page.blocks[0]?.node);
  assert.notEqual(next.blocks[1]?.node, page.blocks[1]?.node);
  assert.equal(next.blocks[2]?.node, page.blocks[2]?.node);
});
