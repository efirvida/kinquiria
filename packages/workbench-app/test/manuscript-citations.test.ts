import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { citeContext, citeKey, citeOption } from "../src/renderer/viewers/manuscript/citations.ts";

describe("where a citation list opens", () => {
  it("opens right after the brace of a cite command, with nothing typed", () => {
    assert.deepEqual(citeContext("Cumulative damage~\\cite{"), { from: 24, query: "" });
  });
  it("takes what was typed since the brace as the query", () => {
    assert.deepEqual(citeContext("\\cite{okon"), { from: 6, query: "okon" });
  });
  it("knows the other cite commands, the starred form and optional arguments", () => {
    for (const line of [
      "\\citep{a",
      "\\citet*{a",
      "\\parencite{a",
      "\\textcite[p.~3]{a",
      "\\citep[see][p.~3]{a",
    ])
      assert.equal(citeContext(line)?.query, "a", line);
  });
  it("completes the key after the last comma, ignoring the space after it", () => {
    assert.deepEqual(citeContext("\\cite{a,b, ne"), { from: 11, query: "ne" });
    assert.deepEqual(citeContext("\\cite{a, "), { from: 9, query: "" });
  });
  it("stays closed once the brace is closed, in another command or in a comment", () => {
    assert.equal(citeContext("\\cite{a} and"), undefined);
    assert.equal(citeContext("see \\ref{fig"), undefined);
    assert.equal(citeContext("% \\cite{"), undefined);
  });
  it("is not fooled by an escaped percent sign", () => {
    assert.deepEqual(citeContext("100\\% of \\cite{x"), { from: 15, query: "x" });
  });
});

describe("the key a reference is cited by", () => {
  it("is the first author's surname and the year, in lower case", () => {
    assert.equal(citeKey({ firstAuthor: "Okonkwo, A.", year: 2019, title: "x" }), "okonkwo2019");
    assert.equal(citeKey({ firstAuthor: "Ana Gómez", year: 2021, title: "x" }), "gomez2021");
  });
  it("falls back to the first word of the title, and leaves out a missing year", () => {
    assert.equal(citeKey({ title: "A stiffness-degradation model", year: 2020 }), "stiffness2020");
    assert.equal(citeKey({ firstAuthor: "Haverkamp", title: "x" }), "haverkamp");
  });
});

describe("a row of the list", () => {
  it("shows the author and the year, and keeps the title for the foot", () => {
    assert.deepEqual(citeOption({ firstAuthor: "Okonkwo", year: 2019, title: "A model" }), {
      key: "okonkwo2019",
      hint: "Okonkwo et al. · 2019",
      title: "A model",
    });
  });
  it("says only what the reference has", () => {
    assert.equal(citeOption({ title: "Untitled work" }).hint, "");
    assert.equal(citeOption({ firstAuthor: "Nakamura", title: "t" }).hint, "Nakamura et al.");
    assert.equal(citeOption({ year: 2020, title: "t" }).hint, "2020");
  });
});
