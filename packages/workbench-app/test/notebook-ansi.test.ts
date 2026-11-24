import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ansiSpans, stripAnsi } from "../src/renderer/views/notebook/ansi.ts";

const E = "\u001b";

describe("ansiSpans", () => {
  it("plain text is one span with no class", () => {
    assert.deepEqual(ansiSpans("hello"), [{ text: "hello", classes: [] }]);
  });
  it("a colour applies until it is reset", () => {
    assert.deepEqual(ansiSpans(`a${E}[31mb${E}[0mc`), [
      { text: "a", classes: [] },
      { text: "b", classes: ["ansi-fg-1"] },
      { text: "c", classes: [] },
    ]);
  });
  it("bright colours use the colour's role; bold and underline stack", () => {
    const [span] = ansiSpans(`${E}[1;4;92mok`);
    assert.deepEqual(span?.classes, ["ansi-fg-2", "ansi-bold", "ansi-underline"]);
  });
  it("256-colour and RGB are consumed without colour, and the next code still applies", () => {
    const spans = ansiSpans(`${E}[38;5;200;1mx${E}[38;2;1;2;3my`);
    assert.deepEqual(spans[0]?.classes, ["ansi-bold"]);
    assert.deepEqual(spans[1]?.classes, ["ansi-bold"]);
  });
  it("other sequences are removed and never shown", () => {
    assert.equal(stripAnsi(`a${E}[2Kb${E}[?25lc`), "abc");
  });
  it("a traceback's coloured header is text again", () => {
    assert.equal(stripAnsi(`${E}[0;31mValueError${E}[0m: bad`), "ValueError: bad");
  });
});
