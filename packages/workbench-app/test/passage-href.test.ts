import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findPassage } from "../src/renderer/views/reader/anchor.ts";
import {
  parsePage,
  parseQuote,
  parseTarget,
  passageHash,
  passageQuote,
  readerHref,
} from "../src/renderer/views/reader/target.ts";

const link = (page: number, quote: string) =>
  passageHash(readerHref({ ref: "lib:R-1" }), page, quote);

describe("the link of a cited passage", () => {
  it("carries the page and the passage's first words, and the reader reads both back", () => {
    const href = link(2, "Mean  grain size\nwas 12 µm & rising.");
    assert.equal(parsePage(href), 2);
    assert.equal(parseQuote(href), "Mean grain size was 12 µm & rising.");
    assert.deepEqual(parseTarget(href), { ref: "lib:R-1" });
  });
  it("cuts a long passage at a word, within 120 characters", () => {
    const quote = passageQuote("word ".repeat(100));
    assert.ok(quote.length <= 120 && quote.endsWith("word"));
  });
  it("has no q when the passage has no text", () => {
    assert.equal(parseQuote(link(2, "  ")), undefined);
    assert.equal(parsePage(link(2, "  ")), 2);
  });
});

describe("finding a cited passage on its page", () => {
  const page =
    "Intro.  The mean grain-\nsize was 12 µm in all\nsamples, which is much lower. Next.";
  it("ignores case, line breaks, hyphenation and spacing", () => {
    const hit = findPassage(page, "the mean grainsize was 12 µm in all samples");
    assert.ok(hit);
    assert.equal(page.slice(hit.start, hit.end), "The mean grain-\nsize was 12 µm in all\nsamples");
  });
  it("falls back to the first words when the end differs", () => {
    const hit = findPassage(
      page,
      "The mean grain size was 12 µm in all samples, which is lower than the batch",
    );
    assert.ok(hit && page.slice(hit.start).startsWith("The mean grain"));
  });
  it("is nothing when the passage is not there", () => {
    assert.equal(findPassage(page, "completely different text about something"), undefined);
    assert.equal(findPassage(page, "  "), undefined);
  });
});
