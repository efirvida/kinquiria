import assert from "node:assert/strict";
import { test } from "node:test";
import {
  citedIn,
  databasesOf,
  givenBy,
  hearing,
  namedUnread,
  readBy,
  readOrigins,
} from "./origins.js";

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
  const west = { id: "S-3", label: "West 1997", kind: "source" as const };
  for (const [said, is] of [
    ["West, Brown and Enquist (1997) derive it.", true],
    ["(West, G. B., Brown, J. H., & Enquist, B. J., 1997)", true],
    ["West, Brown, Enquist et al. 1997", true],
    ["West, unlike what Brown and Enquist (1997) say, doubts it.", false],
    ["West disagrees. Brown and Enquist (1997) derive it.", false],
  ] as const)
    assert.equal(citedIn(west, said), is, said);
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

test("an answer that names a source nobody gave the agent to read says so", () => {
  const known = [
    { id: "S-0001", ref: "thesis:S-0001", label: "Okonkwo 2019" },
    { id: "S-0002", ref: "thesis:S-0002", label: "Haverkamp 2018" },
    { id: "S-0003", ref: "thesis:S-0003", label: "Reyes 2021" },
  ];
  const text =
    "Okonkwo et al. (2019) measured it, Haverkamp 2018 did not, and Reyes (2021) doubts it.\n";
  const nothing = { read: [], heard: "" };
  assert.deepEqual(namedUnread({ text }, known, nothing), {
    at: text.length - 1,
    from: "unread",
    name: "Okonkwo 2019, Haverkamp 2018, Reyes 2021",
    sources: known.map(({ ref, label }) => ({ ref, name: label })),
  });
  // Read, told by the person or a tool, or said already by the agent itself.
  const heard = hearing("Compare it with Reyes 2021.", "review_read", {
    details: { sourceId: "S-0009" },
  });
  const origins = [{ at: 3, from: "unread" as const, name: "Haverkamp et al. 2018" }];
  assert.equal(namedUnread({ text, origins }, known, { read: ["Okonkwo 2019"], heard }), undefined);
  assert.equal(namedUnread({ text: "Nothing is named." }, known, nothing), undefined);
  // A name that begins a line of what a tool said, also when that is JSON inside of JSON.
  for (const said of [
    "References\nReyes 2021. Joints",
    JSON.stringify({ text: "1.\n\tReyes 2021" }),
  ])
    assert.equal(
      namedUnread({ text: "Reyes (2021) doubts it." }, known, {
        read: [],
        heard: hearing("", "library_read", { said }),
      }),
      undefined,
    );
  // Asking for it by its name gives nothing to read; a passage beside the words does.
  const ask = "What does Reyes 2021 say?";
  const reyes = { text: "Reyes (2021) doubts it." };
  const after = (heard: string) => namedUnread(reyes, known, { read: [], heard })?.name;
  assert.equal(after(givenBy(ask)), "Reyes 2021");
  assert.equal(after(givenBy(ask, `Selected: Reyes 2021, page 3: "…"\n${ask}`)), undefined);
  assert.equal(after(givenBy(`${"It was measured again. ".repeat(20)}(Reyes 2021)`)), undefined);
  // A list of titles is no reading; any other tool is.
  assert.equal(hearing("", "library_sources", { id: "S-0001" }), "");
  assert.match(hearing("", "library_how_cited", { id: "S-0001" }), /S-0001/);
  const many = Array.from({ length: 7 }, (_, n) => ({
    id: `S-${n}`,
    ref: `thesis:S-${n}`,
    label: `Name${n} 2001`,
  }));
  const named = namedUnread({ text: many.map(({ label }) => label).join(", ") }, many, nothing);
  assert.equal(named?.name?.split(", ").length, 5);
  assert.ok(named?.name?.endsWith("…"));
});
