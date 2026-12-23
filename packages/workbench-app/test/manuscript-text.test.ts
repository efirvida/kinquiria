import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { objectAt, objectsOf } from "../src/renderer/viewers/manuscript/objects.ts";
import { inOrder, isStale, suggestionOf } from "../src/renderer/viewers/manuscript/suggestion.ts";
import type { Proposal } from "../src/renderer/viewers/manuscript/types.ts";

describe("what the words of a text stand for", () => {
  const text = [
    "\\section{Intro}\\label{sec:intro}",
    "As \\citep[p.~3]{okonkwo2019, haverkamp2018} and % \\cite{hidden}",
    "life rose to \\kqvalue{C-004/mean} cycles (Figure~\\ref{fig:life}).",
    "\\kqfigure[width=.9\\linewidth]{R-3f9a1c72}",
  ].join("\n");
  const { objects } = objectsOf(text);

  it("are found with their lines, and none in a comment", () => {
    assert.deepEqual(
      objects.map(({ kind, name, line }) => [kind, name, line]),
      [
        ["label", "sec:intro", 1],
        ["cite", "okonkwo2019", 2],
        ["cite", "haverkamp2018", 2],
        ["value", "C-004/mean", 3],
        ["ref", "fig:life", 3],
        ["figure", "R-3f9a1c72", 4],
      ],
    );
    for (const { name, from, to } of objects) assert.equal(text.slice(from, to), name);
  });

  it("are the one under the pointer: each key of a citation, and the whole macro of a value", () => {
    const under = (words: string, shift = 1) =>
      objectAt(objects, text.indexOf(words) + shift)?.name;
    assert.equal(under("haverkamp2018"), "haverkamp2018");
    assert.equal(under("\\kqvalue"), "C-004/mean");
    assert.equal(under("\\citep"), undefined);
    assert.equal(under("cycles"), undefined);
  });
});

const proposal = (change: Partial<Extract<Proposal["change"], { quote: string }>>, more = {}) =>
  ({
    id: "p",
    ts: "2026-01-01T00:00:00Z",
    status: "pending",
    inputsChanged: false,
    change: { type: "replace", quote: "", replacement: "", prefix: "", suffix: "", ...change },
    ...more,
  }) as unknown as Proposal;

describe("a suggestion of the agent", () => {
  const text = "First line.\nThe mean life rose markedly under load.\n";

  it("shows only the words that differ, and their place", () => {
    const found = suggestionOf(
      proposal({
        quote: "The mean life rose markedly under load.",
        replacement: "The mean life rose by 31 % under load.",
      }),
      text,
    );
    assert.deepEqual([found.removed, found.added, found.at?.line], ["markedly", "by 31 %", 2]);
    assert.equal(text.slice(found.at?.from).startsWith("markedly"), true);
  });

  it("does not cut a word in two", () => {
    const { removed, added } = suggestionOf(
      proposal({ quote: "rose markedly", replacement: "rose markly" }),
      text,
    );
    assert.deepEqual([removed, added], ["markedly", "markly"]);
  });

  it("has no place when its words are not in the text, or are in it twice", () => {
    const one = proposal({ quote: "absent words", replacement: "x" });
    assert.equal(suggestionOf(one, text).at, undefined);
    const twice = proposal({ quote: "same", replacement: "other" });
    assert.equal(suggestionOf(twice, "same and same").at, undefined);
    const told = proposal({ quote: "same", replacement: "other", prefix: "and " });
    assert.equal(suggestionOf(told, "same and same").at?.from, 9);
  });

  it("is out of date when its file moved on, and those come last", () => {
    const old = proposal({}, { id: "old", inputsChanged: true });
    const fresh = proposal({}, { id: "fresh", ts: "2026-01-02T00:00:00Z" });
    assert.equal(isStale(old), true);
    assert.deepEqual(
      inOrder([old, fresh]).map(({ id }) => id),
      ["fresh", "old"],
    );
  });
});
