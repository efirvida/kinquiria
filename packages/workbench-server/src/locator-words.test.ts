import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decideLocatorValidity, LOCATOR_REASONS } from "@kinquiria/core";
import { inPlainWords } from "./locator-words.js";

describe("the check of a passage in plain words", () => {
  it("says every reason a decision can give without the terms of the format", () => {
    for (const reason of Object.values(LOCATOR_REASONS)) {
      const said = inPlainWords(reason);
      assert.notEqual(said, reason);
      assert.doesNotMatch(said, /locator|structural|asset|extractor|region|resolve/i);
    }
  });

  it("says the limit of a place with no words, and leaves what a person wrote", () => {
    const { limitations } = decideLocatorValidity({
      attempted: true,
      assetAvailable: true,
      structureResolves: true,
      quote: "absent",
    });
    assert.deepEqual(limitations.map(inPlainWords), [
      "There were no words to compare, only the place.",
    ]);
    assert.equal(inPlainWords("The slopes were not compared."), "The slopes were not compared.");
  });
});
