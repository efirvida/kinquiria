import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { authorOf, citeOption } from "../src/renderer/viewers/manuscript/citations.ts";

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
