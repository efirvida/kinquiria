import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { citeContext, citeOption } from "../src/renderer/viewers/manuscript/citations.ts";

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

describe("a row of the list", () => {
  it("shows the author and the year, and keeps the title for the foot", () => {
    assert.deepEqual(
      citeOption({ citeKey: "okonkwo2019", firstAuthor: "Okonkwo", year: 2019, title: "A model" }),
      {
        key: "okonkwo2019",
        hint: "Okonkwo et al. · 2019",
        title: "A model",
      },
    );
  });
  it("inserts the key the server gives, never one derived from the author and year", () => {
    // The row's author and year would derive `okonkwo2019`; the server's key is the one that is inserted.
    assert.equal(
      citeOption({ citeKey: "adaptive", firstAuthor: "Okonkwo", year: 2019, title: "t" }).key,
      "adaptive",
    );
    assert.equal(citeOption({ citeKey: "Müller:2019b", title: "t" }).key, "Müller:2019b");
  });
  it("says only what the reference has", () => {
    assert.equal(citeOption({ citeKey: "k", title: "Untitled work" }).hint, "");
    assert.equal(
      citeOption({ citeKey: "k", firstAuthor: "Nakamura", title: "t" }).hint,
      "Nakamura et al.",
    );
    assert.equal(citeOption({ citeKey: "k", year: 2020, title: "t" }).hint, "2020");
  });
});
