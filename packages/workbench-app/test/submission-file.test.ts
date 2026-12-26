import assert from "node:assert/strict";
import { test } from "node:test";
import { languageName } from "../src/renderer/ui/language.ts";
import {
  onScreen,
  paragraphAt,
  translationsOf,
} from "../src/renderer/viewers/manuscript/suggestion.ts";
import type { Proposal } from "../src/renderer/viewers/manuscript/types.ts";
import {
  fileOf,
  givenIn,
  sectionsAsText,
  sectionsIn,
  sentencesIn,
} from "../src/renderer/views/files/check/file.ts";
import { followRename } from "../src/renderer/views/files/newEntry.ts";

const RULES = {
  name: "Composite Structures",
  source: "Guide for authors",
  takenOn: "2026-12-03",
  abstractWords: 150,
  sections: [{ name: "Discussion", words: 800 }, { name: "Methods" }],
  statements: ["Data availability"],
  formats: ["pdf"],
};

test("rules and a checklist go to a file and come back; a file that does not say its source is refused", () => {
  const kept = { ...RULES, id: "J-1", addedAt: "2026-12-03T10:00:00.000Z" };
  const text = fileOf({ kind: "rules", rules: kept });
  assert.doesNotMatch(text, /J-1|addedAt/);
  assert.deepEqual(givenIn(text), { kind: "rules", rules: RULES });
  const list = { name: "L", source: "A group", takenOn: "2026-12-03", items: ["One", "Two"] };
  assert.deepEqual(givenIn(fileOf({ kind: "list", list })), { kind: "list", list });
  for (const change of [{ source: "" }, { takenOn: "yesterday" }, { kind: "other" }])
    assert.equal(givenIn(JSON.stringify({ ...JSON.parse(text), ...change })), undefined);
  assert.equal(givenIn("not json"), undefined);
  assert.equal(givenIn("null"), undefined);
});

test("the sections of the rules are written one on each line, with the most words of each", () => {
  const sections = [{ name: "Discussion", words: 800 }, { name: "Methods: a note" }];
  assert.deepEqual(sectionsIn("Discussion: 800\n\n Methods: a note "), sections);
  assert.equal(sectionsAsText(sections), "Discussion: 800\nMethods: a note");
});

test("the sentences a person can point at are the ones of the text, with their lines", () => {
  const tex =
    "\\section{Methods}\nWe tested 46 coupons. They were\nbonded.\n% a note\n\n\\begin{itemize}\n\\item Tests ran at 5 Hz.\n\\end{itemize}\n";
  assert.deepEqual(
    sentencesIn("m.tex", tex).map(({ quote, line }) => [quote, line]),
    [
      ["We tested 46 coupons.", 2],
      ["They were\nbonded.", 2],
      ["\\item Tests ran at 5 Hz.", 7],
    ],
  );
  assert.deepEqual(
    sentencesIn("m.tex", "It rose 5\\% then. % TODO: cite\nIt fell.").map(({ quote }) => quote),
    ["It rose 5\\% then.", "It fell."],
  );
  for (const { quote } of sentencesIn("m.tex", tex)) assert.ok(tex.includes(quote));
});

test("the tab of a check follows its manuscript to its new name", () => {
  assert.deepEqual(
    followRename(["a/main.tex", "/check/a/main.tex"], "/check/a/main.tex", "a", "b"),
    { tabs: ["b/main.tex", "/check/b/main.tex"], active: "/check/b/main.tex" },
  );
});

test("a paragraph is the lines with words around a place", () => {
  const tex =
    "\\section{Intro}\nEl daño se\nacumula.\n\\begin{equation}\nD = 1\n\\end{equation}\n\nOther.";
  assert.equal(paragraphAt(tex, tex.indexOf("acumula")), "El daño se\nacumula.");
  assert.equal(paragraphAt(tex, tex.indexOf("Other")), "Other.");
  assert.equal(paragraphAt(tex, 3), "");
});

test("the text a person wrote is found under the accepted one in another language", () => {
  const proposal = (status: string, more: object): Proposal =>
    ({
      id: "P-1",
      path: "main.tex",
      status,
      ts: "2026-12-24T10:00:00Z",
      by: { kind: "agent", name: "" },
      change: {
        type: "replace",
        quote: "El daño se acumula.",
        prefix: "",
        suffix: "",
        replacement: "Damage accumulates.",
      },
      ...more,
    }) as unknown as Proposal;
  const screen = onScreen("One.\nDamage accumulates.\n");
  const language = { language: "en" };
  assert.deepEqual(translationsOf([proposal("accepted", language)], screen), [
    {
      id: "P-1",
      own: "El daño se acumula.",
      language: "en",
      at: { from: 5, to: 24, line: 2 },
    },
  ]);
  assert.deepEqual(
    translationsOf([proposal("pending", language), proposal("accepted", {})], screen),
    [],
  );
  assert.equal(
    translationsOf([proposal("accepted", language)], onScreen("Rewritten."))[0]?.at,
    undefined,
  );
  assert.equal(languageName("en", "es"), "inglés");
});
