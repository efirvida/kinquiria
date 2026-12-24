import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { plainCitation } from "../src/renderer/views/agent/citations.ts";

describe("a citation as plain text in a note", () => {
  it("is the source and its page, without the section", () => {
    assert.equal(plainCitation("Okonkwo et al. 2019 · p. 7 · §4.1"), "Okonkwo et al. 2019, p. 7");
    assert.equal(
      plainCitation("Suresh 1998, Fatigue of Materials · ch. 4 · p. 135"),
      "Suresh 1998, Fatigue of Materials, p. 135",
    );
  });
  it("is the source alone when it has no page", () => {
    assert.equal(plainCitation("Reyes 2021 · §3.2"), "Reyes 2021");
  });
  it("keeps the title of a note, said as a note", () => {
    assert.equal(plainCitation("Your note · Blade fatigue"), "Your note: Blade fatigue");
    assert.equal(
      plainCitation("Agent-written note · Blade fatigue"),
      "Agent-written note: Blade fatigue",
    );
  });
});
