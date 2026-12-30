import assert from "node:assert/strict";
import { test } from "node:test";
import { type Recent, readRecents, seen } from "../src/renderer/shell/recent.ts";

const file = (id: string): Recent => ({ kind: "file", id });

test("what was read last goes first, once, and only the last twenty are kept", () => {
  let list: readonly Recent[] = [];
  for (let at = 0; at < 30; at++) list = seen(list, file(`${at}.md`));
  assert.equal(list.length, 20);
  list = seen(list, file("15.md"));
  assert.deepEqual(list.slice(0, 2), [file("15.md"), file("29.md")]);
  assert.equal(list.filter(({ id }) => id === "15.md").length, 1);
  // The same path in Analysis is another thing to go back to.
  assert.equal(seen(list, { kind: "analysis", id: "15.md" }).slice(0, 2).length, 2);
});

test("what storage holds is read without trust", () => {
  assert.deepEqual(readRecents(null), []);
  assert.deepEqual(readRecents({ kind: "file" }), []);
  assert.deepEqual(readRecents([null, { kind: "page", id: "x" }, { kind: "file" }, file("a.md")]), [
    file("a.md"),
  ]);
});
