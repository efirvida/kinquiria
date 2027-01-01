import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  authorOf,
  citeOption,
  commandOf,
  tiedCitation,
} from "../src/renderer/viewers/manuscript/citations.ts";

describe("a row of the list of citations", () => {
  it("shows the author and the year", () => {
    assert.deepEqual(
      citeOption({ citeKey: "okonkwo2019", firstAuthor: "Okonkwo, A.", year: 2019, title: "t" }),
      { key: "okonkwo2019", title: "t", hint: "Okonkwo et al. · 2019" },
    );
    assert.equal(
      citeOption({ citeKey: "k", firstAuthor: "Ana Gómez", title: "t" }).hint,
      "Gómez et al.",
    );
  });
  it("inserts the key the server gives, never one derived from the author and year", () => {
    assert.equal(
      citeOption({ citeKey: "adaptive", firstAuthor: "Okonkwo", year: 2019, title: "t" }).key,
      "adaptive",
    );
  });
  it("says only what the reference has", () => {
    assert.equal(citeOption({ citeKey: "k", title: "Untitled work" }).hint, "");
    assert.equal(citeOption({ citeKey: "k", year: 2020, title: "t" }).hint, "2020");
  });
});

describe("the author of a row", () => {
  it("is alone when nobody else signs the work", () => {
    assert.equal(authorOf({ firstAuthor: "Haverkamp, Jan", authorCount: 1 }), "Haverkamp");
    assert.equal(authorOf({ firstAuthor: "Okonkwo, A.", authorCount: 3 }), "Okonkwo et al.");
  });
});

describe("a citation written into the text", () => {
  it("is tied to the word, the bracket or the formula before it", () => {
    for (const before of ["life", "of joints)", "in $x$", "year 2019", "\\emph{crack}"])
      assert.equal(tiedCitation(before, "\\cite{a}"), "~\\cite{a}");
  });
  it("is left as it is after a space, a tie, a new line or an opening bracket", () => {
    for (const before of ["", "life ", "life~", "life\n", "(", "{"])
      assert.equal(tiedCitation(before, "\\cite{a}"), "\\cite{a}");
  });
  it("is tied the same when it is the citation of a passage", () => {
    assert.equal(tiedCitation("life", "\\kqcite{p-1}"), "~\\kqcite{p-1}");
    assert.equal(tiedCitation("life ", "\\kqcite{p-1}"), "\\kqcite{p-1}");
    assert.equal(tiedCitation("said", "``so''~\\kqcite{p-1}"), "``so''~\\kqcite{p-1}");
  });
  it("is the only thing that is tied", () => {
    assert.equal(tiedCitation("Figure", "\\ref{fig:a}"), "\\ref{fig:a}");
  });
  it("goes against the word when it is a note, and apart from it in brackets", () => {
    assert.equal(tiedCitation("life", "\\footcite{a}"), "\\footcite{a}");
    assert.equal(tiedCitation("life", "\\citep{a}"), "~\\citep{a}");
  });
});

describe("the command of a new citation", () => {
  const uses = (...commands: string[]) => commands.map((command) => ({ command }));
  it("is the one the manuscript uses the most beside its sentences", () => {
    assert.equal(commandOf(uses("citet", "citet", "citet", "citep", "cite", "citep")), "citep");
    assert.equal(commandOf(uses("parencite")), "parencite");
  });
  it("is the one of LaTeX when nothing says another", () => {
    assert.equal(commandOf([{}, ...uses("citet", "nocite")]), "cite");
  });
});
