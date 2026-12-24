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
});
