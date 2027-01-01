import assert from "node:assert/strict";
import { test } from "node:test";
import { contentHash } from "@kinquiria/core/content-hash";
import type { GroundedHit } from "@kinquiria/harness";
import {
  citationOf,
  HitRegistry,
  nameSources,
  newTurn,
  plainWords,
  resolveText,
  searchOutcome,
  summarize,
} from "./grounded.js";

const passage = (n: number, extra: Partial<GroundedHit> = {}): GroundedHit => ({
  handle: `[[h:${n}]]`,
  kind: "passage",
  label: `Okonkwo et al. 2019 · p. ${n}`,
  text: `quote ${n}`,
  score: 1,
  libraryId: "thesis",
  sourceId: `S-000${n}`,
  qualifiedRef: `thesis:S-000${n}`,
  textAssetId: `sha256:${String(n).repeat(64)}`,
  block: { start: 0, end: 10 },
  ...extra,
});
const note = (n: number, by: "person" | "agent"): GroundedHit => ({
  handle: `[[n:${n}]]`,
  kind: "note",
  label: by === "agent" ? "Agent-written note · T" : "Your note · T",
  text: "note text",
  score: 1,
  noteId: "R-aaaaaaaa",
  notePath: "notes/t.md",
  by,
});

test("handles become citations numbered by first appearance, a repeat keeps its number", () => {
  const registry = new HitRegistry([passage(1), passage(2)]);
  const turn = newTurn(1);
  const out = resolveText(
    "a1",
    "First [[h:2]] then second [[h:1]], and again [[h:2]].",
    registry,
    turn,
  );
  assert.equal(out.text, "First[1] then second[2], and again[1].");
  assert.deepEqual(out.segments, [
    { kind: "text", text: "First" },
    { kind: "citation", n: 1 },
    { kind: "text", text: " then second" },
    { kind: "citation", n: 2 },
    { kind: "text", text: ", and again" },
    { kind: "citation", n: 1 },
    { kind: "text", text: "." },
  ]);
  assert.deepEqual(turn.order, ["[[h:2]]", "[[h:1]]"]);
  // Streaming the same text again gives the same numbers.
  assert.equal(resolveText("a1", "First [[h:2]] then", registry, turn).text, "First[1] then");
});

test("a handle no search returned is unresolved and counted, not numbered", () => {
  const registry = new HitRegistry([passage(1)]);
  const turn = newTurn(1);
  const out = resolveText("a1", "Claim [[h:9]] and [[h:9]] and [[x:1]].", registry, turn);
  assert.equal(out.text, "Claim[?] and[?] and [[x:1]].");
  assert.equal(turn.unresolved.size, 1);
  assert.deepEqual(out.segments.filter((s) => s.kind === "unresolved").length, 2);
  assert.equal(turn.numbering.size, 0);
});

test("a handle still being typed is not shown", () => {
  const registry = new HitRegistry([passage(3)]);
  for (const partial of ["Text [", "Text [[", "Text [[h", "Text [[h:", "Text [[h:3", "Text [[h:3]"])
    assert.equal(resolveText("a1", partial, registry, newTurn(1)).text, "Text", partial);
});

test("gap lines are taken out of the text into the turn's gaps", () => {
  const registry = new HitRegistry([passage(1)]);
  const turn = newTurn(1);
  const out = resolveText(
    "a1",
    "Answer [[h:1]].\n\nNot found in the selected sources: the exponent under variable-amplitude loading — I will not assume one.\n",
    registry,
    turn,
  );
  assert.equal(out.text, "Answer[1].");
  assert.deepEqual(turn.gaps.get("a1"), [
    "the exponent under variable-amplitude loading — I will not assume one.",
  ]);
  // The marker being typed is not shown.
  assert.equal(
    resolveText("a2", "Answer.\nNot found in the sel", registry, newTurn(2)).text,
    "Answer.",
  );
});

test("the marker of a gap is never left in the text, however the agent dresses it", () => {
  const registry = new HitRegistry([passage(1)]);
  const gapOf = (raw: string) => {
    const turn = newTurn(1);
    const { text } = resolveText("a1", raw, registry, turn);
    assert.doesNotMatch(text, /not found in the selected sources/i, raw);
    return { text, gaps: turn.gaps.get("a1") };
  };
  for (const line of [
    "**Not found in the selected sources:** el exponente.",
    "**Not found in the selected sources**: el exponente.",
    "- **Not found in the selected sources:** el exponente.",
    "1. Not found in the selected sources: el exponente.",
    "> _Not found in the selected sources:_ el exponente.",
    "### Not found in the selected sources: el exponente.",
  ])
    assert.deepEqual(gapOf(`Respuesta [[h:1]].\n\n${line}`), {
      text: "Respuesta[1].",
      gaps: ["el exponente."],
    });
  // Written at the end of a paragraph: the words before it stay, and what follows is the gap.
  assert.deepEqual(
    gapOf("La vida cae [[h:1]]. Not found in the selected sources: el exponente.\n\nOtro párrafo."),
    { text: "La vida cae[1].\n\nOtro párrafo.", gaps: ["el exponente."] },
  );
  // Being typed, with its dress.
  assert.equal(
    resolveText("a2", "Respuesta.\n**Not found in the sel", registry, newTurn(2)).text,
    "Respuesta.",
  );
});

test("the turn summary: ungrounded when it answered with no search; gaps from searches only when the agent wrote none", () => {
  const registry = new HitRegistry([passage(1)]);
  const none = newTurn(1);
  none.answered = true;
  assert.equal(summarize(none, registry)?.state, "ungrounded");
  assert.equal(summarize(newTurn(2), registry), undefined);

  const empty = newTurn(3);
  empty.answered = true;
  empty.searches = 2;
  empty.empty.push("alpha", "alpha");
  const found = summarize(empty, registry);
  assert.equal(found?.state, "grounded");
  assert.deepEqual(found?.gaps, [{ text: "“alpha”", origin: "search" }]);

  empty.gaps.set("a1", ["something"]);
  assert.deepEqual(summarize(empty, registry)?.gaps, [{ text: "something", origin: "agent" }]);

  const mixed = newTurn(4);
  mixed.answered = true;
  mixed.searches = 2;
  mixed.empty.push("alpha");
  assert.deepEqual(summarize(mixed, registry)?.gaps, []);
});

test("citations keep the hit's stored text and hash it; notes are marked by who wrote them", () => {
  const found = citationOf(passage(1), 1);
  assert.equal(found.quote, "quote 1");
  assert.equal(found.quoteHash, contentHash("quote 1"));
  assert.equal(found.evidence, "literature");
  assert.equal(found.stale, false);
  assert.equal(citationOf(note(2, "person"), 2).evidence, "your-note");
  const agent = citationOf(note(3, "agent"), 3);
  assert.equal(agent.evidence, "agent-note");
  assert.equal(agent.sourceId, undefined);
});

test("a citation shows the part of a long passage that the answer rests on", () => {
  const text = `Joints are old. ${"Many words follow. ".repeat(40)}The limit was 12.5 MPa for steel. ${"Others end it. ".repeat(40)}`;
  const registry = new HitRegistry([{ ...passage(1), text }]);
  const turn = newTurn(1);
  resolveText("a1", "It was tested. The limit for steel is 12.5 MPa [[h:1]].", registry, turn);
  const cited = summarize(turn, registry)?.citations[0];
  assert.match(cited?.quote ?? "", /The limit was 12\.5 MPa for steel/);
  assert.ok((cited?.quote?.length ?? 0) <= 400 && text.includes(cited?.quote ?? "-"));
});

test("only a well-formed result of the search builds the registry; a note cannot carry a literature handle", () => {
  const good = {
    content: [{ type: "text", text: JSON.stringify({ hits: [passage(1), note(2, "agent")] }) }],
  };
  assert.equal(searchOutcome(good)?.hits.length, 2);
  assert.equal(searchOutcome({ details: { hits: [] } })?.status, "no_evidence");
  const forged = {
    hits: [
      { ...note(2, "agent"), handle: "[[h:2]]" },
      { ...passage(1), handle: "[[n:1]]" },
      { handle: "[[h:5]]" },
    ],
  };
  assert.equal(searchOutcome(forged)?.hits.length, 0);
  assert.equal(searchOutcome("not json"), undefined);
  assert.equal(searchOutcome({ ok: true }), undefined);
});

test("the trace is plain words: no tool, handle or syntax; what was found is told apart", () => {
  const places = {
    name: (id: string) =>
      id === "thesis" ? "thesis" : id === "fatigue-extra" ? "fatigue-extra" : id,
    nameOfRoot: (root: string) => (root === "/libs/thesis" ? "thesis" : undefined),
    libraries: ["thesis", "fatigue-extra"],
    notes: false,
  };
  const input = { query: "Basquin exponent, glass/epoxy" };
  assert.deepEqual(plainWords("library_search_across", input, {}, places), {
    tool: "Searching your libraries",
    summary: "Searching your libraries for “Basquin exponent, glass/epoxy”",
    looked: { query: "Basquin exponent, glass/epoxy" },
  });
  const hits = [passage(1), passage(2, { libraryId: "fatigue-extra" }), passage(3)].map((hit, k) =>
    k === 2 ? { ...hit, sourceId: "S-0001" } : hit,
  );
  const done = plainWords(
    "library_search_across",
    input,
    { outcome: { status: "ok", hits } },
    places,
  );
  assert.equal(
    done.summary,
    "Searched your libraries for “Basquin exponent, glass/epoxy” · 3 passages",
  );
  assert.deepEqual(done.looked?.found, {
    passages: 3,
    sources: 2,
    libraries: ["thesis", "fatigue-extra"],
    inNotes: 0,
    meaning: false,
  });
  assert.equal(
    plainWords(
      "library_retrieve",
      { query: "x", libraryRoot: "/libs/thesis" },
      { outcome: { status: "ok", hits: [passage(1)] } },
      places,
    ).summary,
    "Looked in Library ‘thesis’ for “x” · 1 passage",
  );
  assert.equal(
    plainWords(
      "library_search_across",
      { query: "x" },
      { outcome: { status: "no_evidence", hits: [] } },
      places,
    ).summary,
    "Searched your libraries for “x” · no passages",
  );
  const withNotes = plainWords(
    "library_search_across",
    { query: "x" },
    { outcome: { status: "ok", hits: [passage(1), note(2, "person")] } },
    { ...places, notes: true },
  );
  assert.equal(withNotes.summary, "Searched your libraries for “x” · 2 passages");
  assert.deepEqual(withNotes.looked?.found, {
    passages: 1,
    sources: 1,
    libraries: ["thesis"],
    inNotes: 1,
    meaning: false,
  });
  assert.equal(
    plainWords("library_search_across", { query: "x" }, { failed: true }, places).summary,
    "Could not search your libraries for “x”",
  );
  const other = plainWords("workspace_read", { path: "notes/a.md" }, {}, places);
  assert.doesNotMatch(JSON.stringify(other), /workspace|notes\/a/);
});

test("outside a grounded session a handle becomes the source's name, with its place to open", () => {
  const registry = new HitRegistry([
    passage(1, { label: "Okonkwo et al. 2019 · p. 7 · §4.1", page: 7 }),
    passage(2, { label: "Reyes 2020 · § Results" }),
  ]);
  const raw =
    "It is 0.75 [[h:1]], not 0.67 [[h:2]][[h:1]].\n\nUnknown [[h:9]]. (see [[h:2]])\n\nMine.";
  const own = { at: raw.indexOf("\n\nUnknown"), from: "own" as const };
  const { text, cites, marks } = nameSources(raw, registry, [own]);
  assert.equal(
    text,
    "It is 0.75 (Okonkwo et al. 2019, p. 7), not 0.67 (Reyes 2020, § Results; Okonkwo et al. 2019, p. 7).\n\nUnknown. (see Reyes 2020, § Results)\n\nMine.",
  );
  assert.deepEqual(
    cites.map(({ at, end }) => text.slice(at, end)),
    [
      "Okonkwo et al. 2019, p. 7",
      "Reyes 2020, § Results",
      "Okonkwo et al. 2019, p. 7",
      "Reyes 2020, § Results",
    ],
  );
  assert.deepEqual(cites[0], { at: 12, end: 37, quote: "quote 1", ref: "thesis:S-0001", page: 7 });
  assert.equal(text.slice(0, marks[0]?.at).endsWith("p. 7)."), true);
  assert.equal(nameSources("Said [[h:", registry, []).text, "Said ");
});

test("a record named in an answer becomes its name, and is drawn when it is alone on its line", () => {
  const known: Record<
    string,
    { name: string; type: "claim" | "figure" | "table"; newer?: string }
  > = {
    "C-004": { name: "C-004", type: "claim" },
    "R-0000000a": { name: "Fit, first", type: "table", newer: "R-0000000b" },
    "R-0000000b": { name: "Fit", type: "table" },
    "R-0000000c": { name: "The curve", type: "figure" },
  };
  const said = (raw: string) => {
    const { text, records } = nameSources(raw, new HitRegistry(), [], (id) => known[id]);
    return [text, records.map(({ at, end, ...rest }) => [text.slice(at, end), rest])];
  };
  assert.deepEqual(
    said("It changed:\n\n[[R-0000000a -> R-0000000b]]\n\nC-004 rests on [[R-0000000b]]."),
    [
      "It changed:\n\nFit\n\nC-004 rests on Fit.",
      [
        ["Fit", { id: "R-0000000a", newer: "R-0000000b", card: true }],
        ["C-004", { id: "C-004" }],
      ],
    ],
  );
  // Only two tables are compared: anything else is drawn one after the other.
  assert.deepEqual(said("[[R-0000000a → R-0000000c]]"), [
    "Fit, first\n\nThe curve",
    [
      ["Fit, first", { id: "R-0000000a", card: true }],
      ["The curve", { id: "R-0000000c", card: true }],
    ],
  ]);
  // Named and not drawn: the page draws them after the text, and the two versions as what changed.
  assert.deepEqual(said("From R-0000000a to R-0000000b, as R-0000000c shows."), [
    "From Fit, first to Fit, as The curve shows.",
    [
      ["", { id: "R-0000000a", newer: "R-0000000b", card: true }],
      ["", { id: "R-0000000c", card: true }],
    ],
  ]);
  // Between code marks it is the same name; an id nobody knows stays as it was written.
  assert.deepEqual(said("See `C-004`, not `R-00000009`."), [
    "See C-004, not `R-00000009`.",
    [["C-004", { id: "C-004" }]],
  ]);
  // An id nobody knows, one inside a line of code and one inside another name stay words.
  assert.deepEqual(said("[[R-ffffffff]] `x = C-004` C-004/mean AC-0041"), [
    "R-ffffffff `x = C-004` C-004/mean AC-0041",
    [],
  ]);
  // One being typed is not shown.
  assert.deepEqual(said("Look: [[R-0000000a -> R-00"), ["Look: ", []]);
});

test("what an answer says of itself keeps its place when a record is named before it", () => {
  const raw = "[[R-0000000b]] holds.\n\nMine.";
  const { text, marks } = nameSources(raw, new HitRegistry(), [{ at: raw.length }], () => ({
    name: "A long title of a table",
    type: "table",
  }));
  assert.equal(marks[0]?.at, text.length);
});
