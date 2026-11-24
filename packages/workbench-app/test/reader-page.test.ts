import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parsePage, parseTarget, readerHref } from "../src/renderer/views/reader/target.ts";

describe("the page a reader address asks for", () => {
  it("is the number after page=", () => {
    assert.equal(parsePage("#/reader?ref=lib%3AR-1&page=7"), 7);
    assert.equal(parsePage("#/reader?page=3&path=papers%2Fa.pdf"), 3);
  });
  it("is nothing when there is none or it is not a page number", () => {
    assert.equal(parsePage("#/reader?ref=lib%3AR-1"), undefined);
    assert.equal(parsePage("#/reader?ref=x&page=0"), undefined);
    assert.equal(parsePage("#/reader?ref=x&page=-2"), undefined);
    assert.equal(parsePage("#/reader?ref=x&page=abc"), undefined);
    assert.equal(parsePage("#/reader?ref=x&page=2.5"), undefined);
    assert.equal(parsePage("#/library?page=4"), undefined);
  });
  it("leaves the target alone, so the tab is the same one", () => {
    assert.deepEqual(parseTarget("#/reader?ref=lib%3AR-1&page=7"), { ref: "lib:R-1" });
    assert.equal(readerHref({ ref: "lib:R-1" }), "#/reader?ref=lib%3AR-1");
  });
  it("reads what a grounded answer's link builds", () => {
    // passage-href.ts: `${readerHref({ ref })}&page=${citation.page}`
    const href = `${readerHref({ ref: "lib:R-1" })}&page=12`;
    assert.equal(parsePage(href), 12);
    assert.deepEqual(parseTarget(href), { ref: "lib:R-1" });
  });
});
