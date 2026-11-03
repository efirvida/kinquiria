import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { prepareMarkdown, wikilinkTarget } from "../src/renderer/ui/markdown-text.ts";

describe("prepareMarkdown", () => {
  const text =
    "Check it against [[C-004]] and **bold** [a link](https://example.org) [[two words]]";
  it("leaves the text identical when wikilinks are not asked for (every other caller)", () => {
    assert.equal(prepareMarkdown(text, false), text);
  });
  it("turns each [[Target]] into a link the renderer draws as a chip", () => {
    const out = prepareMarkdown(text, true);
    assert.equal(wikilinkTarget("#wikilink:C-004"), "C-004");
    assert.match(out, /\(#wikilink:C-004\)/);
    assert.match(out, /\(#wikilink:two%20words\)/);
    assert.ok(out.includes("[a link](https://example.org)"));
  });
  it("reads a wikilink address back, and nothing else", () => {
    assert.equal(wikilinkTarget("#wikilink:two%20words"), "two words");
    assert.equal(wikilinkTarget("https://example.org"), undefined);
    assert.equal(wikilinkTarget(undefined), undefined);
  });
});
