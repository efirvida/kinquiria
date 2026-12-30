import assert from "node:assert/strict";
import { test } from "node:test";
import { invariantChanges } from "./latex-invariants.js";

const changes = (before: string, after: string) =>
  invariantChanges(before, after).map((c) => `${c.change} ${c.kind} ${c.item}`);

test("a rewording that keeps everything changes nothing", () => {
  assert.deepEqual(
    changes(
      "Joints fail at $\\sigma_a = 12$ in 41 of 48 cases \\cite{a,b}, see \\ref{fig:sn}.",
      "As \\ref{fig:sn} shows, in 41 of 48 cases the joints failed at $\\sigma_a = 12$ \\cite{b,a}.",
    ),
    [],
  );
});

test("each kind is said with what is missing and what is new", () => {
  assert.deepEqual(changes("It rose \\cite{a}.", "It rose \\cite{b}."), [
    "removed citation a",
    "added citation b",
  ]);
  assert.deepEqual(changes("See \\ref{fig:a}.", "See it."), ["removed reference fig:a"]);
  assert.deepEqual(changes("\\label{sec:a}", ""), ["removed label sec:a"]);
  assert.deepEqual(changes("life \\kqvalue{life-1} h", "life 12 h"), [
    "removed value \\kqvalue{life-1}",
    "added number 12 h",
  ]);
  assert.deepEqual(changes("where $x^2$", "where $x^3$"), [
    "removed formula $x^2$",
    "added formula $x^3$",
  ]);
  assert.deepEqual(changes("It fell 12\\,\\% here.", "It fell 21\\,\\% here."), [
    "removed number 12 \\%",
    "added number 21 \\%",
  ]);
});

test("a number is counted with its unit and as often as it is there", () => {
  assert.deepEqual(changes("12 MPa", "12 kPa"), ["removed number 12 MPa", "added number 12 kPa"]);
  assert.deepEqual(changes("7 and 7", "7"), ["removed number 7"]);
  assert.deepEqual(changes("\\SI{12}{MPa}", "\\SI{12}{kPa}").length, 2);
});

test("a number in a key, a comment or a word is not a number of the text", () => {
  assert.deepEqual(changes("as shown \\cite{smith2019}", "as was shown \\cite{smith2019}"), []);
  assert.deepEqual(changes("text % 12 to do\n", "text\n"), []);
  assert.deepEqual(changes("the H2 bond", "the bond"), []);
  assert.deepEqual(changes("the model", "the 3D model, not a 2-D one"), []);
  assert.deepEqual(changes("it took 3 d", "it took 4 d").length, 2);
});

const translated = (from: string | undefined, to: string, before: string, after: string) =>
  invariantChanges(before, after, {
    from,
    to,
    start: 0,
    before: before.length,
    after: after.length,
  }).map((c) => `${c.change} ${c.kind} ${c.item}`);
const kept = (from: string | undefined, to: string, before: string, after: string) =>
  assert.deepEqual(translated(from, to, before, after), [], `${from} ${before} -> ${to} ${after}`);
const lost = (from: string | undefined, to: string, before: string, after: string) =>
  assert.notDeepEqual(
    translated(from, to, before, after),
    [],
    `${from} ${before} -> ${to} ${after}`,
  );

test("a translated number is the same when each language writes it so", () => {
  kept("es", "en", "Subió 1,5 veces.", "It rose 1.5 times.");
  kept("en", "es", "It rose 1.5 times.", "Subió 1,5 veces.");
  kept(
    "es",
    "en",
    "Fueron 1.500 ciclos y 1.234.567,25 MPa.",
    "They were 1,500 cycles and 1,234,567.25 MPa.",
  );
  kept("es", "en", "Fueron 12.500 ciclos.", "They were 12500 cycles.");
  kept("fr", "en", "Soit 12\\,500,5 MPa.", "That is 12,500.5 MPa.");
  kept("de", "en", "Es waren 1.500,75 g.", "It was 1,500.75 g.");
  kept("pt", "it", "Foram 1,5 h.", "Erano 1,5 h.");
  // A range and a negative number.
  kept("es", "en", "De 1,5--2,5 y de 3,5-4,5 mm.", "From 1.5--2.5 and from 3.5-4.5 mm.");
  kept("es", "en", "Bajó a −1,5 y -1.200.", "It fell to −1.5 and -1,200.");
  // As its own region writes it.
  kept("en", "es-MX", "It rose 1.5 times.", "Subió 1.5 veces.");
});

test("a translated number that would be read as another one is a change", () => {
  assert.deepEqual(translated("es", "en", "Subió 1,500 veces.", "It rose 1,500 times."), [
    "removed number 1,500",
    "added number 1,500",
  ]);
  lost("en", "es", "It was 1,500 cycles.", "Fueron 1,500 ciclos.");
  lost("es", "en", "Fueron 1.500 ciclos.", "They were 1.500 cycles.");
  lost("es", "en", "Subió 1,5 veces.", "It rose 15 times.");
  lost("es", "en", "Subió 1,50 veces.", "It rose 1.5 times.");
  lost("es", "en", "Bajó -1,5 mm.", "It fell 1.5 mm.");
  lost("es", "en", "Son 1,5 MPa.", "It is 1.5 kPa.");
  lost("es", "en", "Son 1,5 y 1,5.", "It is 1.5.");
  // The digits after a grouping are seen too.
  lost("es", "es", "Son 1\\,234,5 g.", "Son 1\\,234,7 g.");
});

test("a numeral that its language does not write stays as it is", () => {
  kept("es", "en", "Con p = 0.05 y la versión 3.2.1.", "With p = 0.05 and version 3.2.1.");
  lost("es", "en", "Con p = 0.05.", "With p = 0,05.");
  // Left as it was, and not another number in the other language: a version or a section keeps its point.
  kept("en", "es", "Python 3.12, section 2.1.", "Python 3.12, sección 2.1.");
  kept("es", "en", "Subió 1,5 veces.", "It rose 1,5 times.");
});

test("a number is not read when the language could not be told, or is the same", () => {
  kept(undefined, "en", "Son 12 y 0,5 y 1.25.", "It is 12 and 0,5 and 1.25.");
  lost(undefined, "en", "Son 1,5.", "It is 1.5.");
  lost(undefined, "en", "Son 1,500.", "It is 1,500.");
  lost("es", "es", "Son 1,5.", "Son 1.5.");
  lost("en", "en-GB", "It is 1.5.", "It is 1,5.");
  kept("en", "en-GB", "It is 1,500.", "It was 1,500.");
  assert.notDeepEqual(invariantChanges("Son 1,5.", "Son 1.5."), []);
});

test("in a formula, a citation, a label or a quantity macro no number changes its writing", () => {
  lost("es", "en", "Es $x = 1,5$.", "It is $x = 1.5$.");
  kept("es", "en", "Es $x = 1{,}5$.", "It is $x = 1{,}5$.");
  lost("es", "en", "Según \\cite[p.~1,5]{a1.500}.", "As in \\cite[p.~1,5]{a1,500}.");
  lost("es", "en", "Son \\qty{1,5}{MPa}.", "It is \\qty{1.5}{MPa}.");
  lost("es", "en", "Ver \\ref{t:1.500}.", "See \\ref{t:1,500}.");
});

test("only the numbers of the passage are read in its languages; the rest of the text stays", () => {
  const [head, tail] = ["It is 1,500 and 1.5.\n\n", "\n\nAlso 1,500 and 2.5."];
  const [own, theirs] = ["Son 1,5 y 1.500.", "They are 1.5 and 1,500."];
  const at = { from: "es", to: "en", start: head.length };
  const lengths = { before: own.length, after: theirs.length };
  assert.deepEqual(
    invariantChanges(head + own + tail, head + theirs + tail, { ...at, ...lengths }),
    [],
  );
});
