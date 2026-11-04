import assert from "node:assert/strict";
import { test } from "node:test";
import type { GroundedHit } from "@kinquiria/harness";
import {
  citationOf,
  HitRegistry,
  newTurn,
  plainWords,
  resolveText,
  searchOutcome,
  sha256,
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
  assert.equal(found.quoteHash, sha256("quote 1"));
  assert.equal(found.evidence, "literature");
  assert.equal(found.stale, false);
  assert.equal(citationOf(note(2, "person"), 2).evidence, "your-note");
  const agent = citationOf(note(3, "agent"), 3);
  assert.equal(agent.evidence, "agent-note");
  assert.equal(agent.sourceId, undefined);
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

test("the trace is plain words: no tool, handle or syntax; the detail is the mockup's", () => {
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
  assert.equal(
    done.detail,
    "3 passages from 2 sources in Library ‘thesis’ and ‘fatigue-extra’, matched on the words of your question. They were found, not checked against any claim.",
  );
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
  assert.match(
    withNotes.detail ?? "",
    /1 passage from 1 source in Library ‘thesis’ and 1 passage from your notes, matched on the words of your question/,
  );
  assert.equal(
    plainWords("library_search_across", { query: "x" }, { failed: true }, places).summary,
    "Could not search your libraries for “x”",
  );
  const other = plainWords("workspace_read", { path: "notes/a.md" }, {}, places);
  assert.doesNotMatch(JSON.stringify(other), /workspace|notes\/a/);
});
