import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  counted,
  distinctSources,
  plainCitation,
  scopeWords,
  splitLabel,
} from "../src/renderer/views/agent/citations.ts";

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

describe("the cited list and the header", () => {
  it("splits a label into the source and where in it", () => {
    assert.deepEqual(splitLabel("Okonkwo et al. 2019 · p. 7 · §4.1"), {
      title: "Okonkwo et al. 2019",
      where: "p. 7 · §4.1",
    });
    assert.deepEqual(splitLabel("Okonkwo"), { title: "Okonkwo", where: "" });
  });
  it("counts with the right number", () => {
    assert.equal(counted(1, "source", "sources"), "1 source");
    assert.equal(counted(0, "note", "notes"), "0 notes");
  });
  it("counts sources, not passages", () => {
    const cite = (qualifiedRef: string, n: number) =>
      ({ n, qualifiedRef, label: `x${n}` }) as never;
    assert.equal(distinctSources([cite("a:1", 1), cite("a:1", 2), cite("a:2", 3)]), 2);
  });
  it("names the scope as the chip does", () => {
    const item = (kind: "library" | "notes", selected: boolean) => ({ kind, selected }) as never;
    const scope = (...items: unknown[]) => ({ items }) as never;
    assert.equal(
      scopeWords(scope(item("library", true), item("library", true), item("notes", true))),
      "2 libraries, notes",
    );
    assert.equal(scopeWords(scope(item("library", true), item("notes", false))), "1 library");
    assert.equal(scopeWords(scope(item("library", false), item("notes", true))), "notes");
  });
});
