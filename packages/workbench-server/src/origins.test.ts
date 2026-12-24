import assert from "node:assert/strict";
import { test } from "node:test";
import { citedIn, databasesOf, readBy, readOrigins } from "./origins.js";

test("the marks of an answer become where its statements come from, checked against what was asked", () => {
  const raw =
    "Two works give a value.\n{{web: OpenAlex}}\n\nUsually 20 to 30 %. {{own knowledge}}\n\nOne more.\n{{web: Scopus}}\n{{not found: the fatigue limit}}";
  const { text, origins } = readOrigins(raw, new Set(["openalex"]));
  assert.equal(text, "Two works give a value.\n\nUsually 20 to 30 %.\n\nOne more.");
  assert.deepEqual(
    origins.map(({ at, ...origin }) => [text.slice(0, at).split("\n").at(-1), origin]),
    [
      ["Two works give a value.", { from: "web", name: "OpenAlex" }],
      ["Usually 20 to 30 %.", { from: "own" }],
      // A database that was never asked is no origin.
      ["One more.", { from: "own" }],
      ["One more.", { from: "missing", name: "the fatigue limit" }],
    ],
  );
  // While it is being written, half a mark is not shown; braces of LaTeX are left alone.
  assert.equal(readOrigins("A value.\n{{web: Open", new Set()).text, "A value.\n");
  assert.equal(readOrigins("$x^{{2}}$ {{y}}", new Set()).text, "$x^{{2}}$ {{y}}");
});

test("what was read is told from what the answer names", () => {
  const read = readBy(
    "library_retrieve",
    { libraryRoot: "lib" },
    { details: { hits: [{ sourceId: "S-1" }, { sourceId: "S-1" }, { sourceId: "S-2" }] } },
    (root, id) =>
      root === "lib" ? { "S-1": "Okonkwo 2019", "S-2": "Suresh 1998" }[id] : undefined,
  );
  assert.deepEqual(
    read.map(({ label }) => label),
    ["Okonkwo 2019", "Suresh 1998"],
  );
  const answer =
    "As in Okonkwo et al. 2019, page 7. Suresh is older (1998 is not its limit). See C-0041.";
  assert.deepEqual(
    read.map((one) => citedIn(one, answer)),
    [true, false],
  );
  assert.equal(citedIn({ id: "C-004", label: "C-004", kind: "claim" }, answer), false);
  // A list of titles gives nothing to read.
  assert.deepEqual(
    readBy("workspace_search", {}, { details: { hits: [{ id: "n" }] } }, () => ""),
    [],
  );
  assert.deepEqual(
    databasesOf(
      "discovery_search",
      {},
      { details: { coverage: [{ provider: "semantic-scholar" }] } },
    ),
    ["semanticscholar"],
  );
});
