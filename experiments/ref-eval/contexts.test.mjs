import assert from "node:assert/strict";
import { test } from "node:test";
import { authorYearMarkers, compareContexts, entryKey, nodeContexts, numericMarkers, sameSentence } from "./contexts.mjs";

test("numeric markers: single, list, range, mixed", () => {
  const m = numericMarkers("A [3] and [3,5] and [3-7] and [1, 4–6].");
  assert.deepEqual(m.map((x) => x.nums), [[3], [3, 5], [3, 4, 5, 6, 7], [1, 4, 5, 6]]);
});

test("superscript numerals are not markers", () => {
  assert.equal(numericMarkers("Wind turbines grow2,3 every year.").length, 0);
});

test("author-year markers: parenthetical groups and narrative", () => {
  const m = authorYearMarkers("Loads grow (Smith et al., 2019; Lee and Kim 2020a). Garcia (2015) agrees; Brown & Wu (2018, 2019) too.");
  const cites = m.flatMap((x) => x.cites.map((c) => `${c.surname}:${c.year}`));
  assert.deepEqual(cites.sort(), ["Brown:2018", "Brown:2019", "Garcia:2015", "Lee:2020a", "Smith:2019"]);
});

test("multi-word names and organisations link", () => {
  const entries = [{ text: "Le Pivert, F., Roberts, A., 2024. Routing. Ocean Eng. 305." }, { text: "The Crown Estate, 2024. Floating wind [Online]." }];
  const body = [{ text: "Routing was studied before (Le Pivert et al., 2024) and leasing is described (The Crown Estate, 2024) elsewhere." }];
  assert.deepEqual(nodeContexts(body, entries, "author-year").contexts.map((c) => c.entry), [0, 1]);
});

test("entryKey reads surname and year in both name orders", () => {
  assert.deepEqual(entryKey("Smith, J., Lee, K., 2019. A title. J 1, 2."), { surname: "smith", year: "2019", suffix: "" });
  assert.deepEqual(entryKey("J. Smith and K. Lee (2019b). A title."), { surname: "smith", year: "2019", suffix: "b" });
  assert.equal(entryKey("Volk D, Kallesøe B 2020 J. Phys.").surname, "volk");
});

test("numeric contexts link by label and take sentence plus previous", () => {
  const entries = [{ label: 1, text: "A" }, { label: 2, text: "B" }];
  const body = [{ text: "Wind is growing fast every year. Larger rotors are needed [2]. Other sentence follows here." }];
  const r = nodeContexts(body, entries, "numeric-bracket");
  assert.equal(r.contexts.length, 1);
  assert.equal(r.contexts[0].entry, 1);
  assert.equal(r.contexts[0].sentence, "Larger rotors are needed [2].");
  assert.equal(r.contexts[0].previous, "Wind is growing fast every year.");
});

test("author-year linking: unique ok, ambiguous and unknown counted", () => {
  const entries = [
    { text: "Smith, J., 2019. A title. J 1." },
    { text: "Smith, K., 2019. Another title. J 2." },
    { text: "Lee, K., 2020. Third. J 3." },
  ];
  const body = [{ text: "As shown by Lee (2020) and others (Smith 2019; Nobody 2001) in the wind field." }];
  const r = nodeContexts(body, entries, "author-year");
  assert.deepEqual(r.contexts.map((c) => c.entry), [2]);
  assert.equal(r.ambiguous, 1);
  assert.equal(r.unlinked, 1);
});

test("sameSentence tolerates hyphenation noise", () => {
  assert.ok(sameSentence("Larger rotors are needed for the next generation [2].", "Larger rotors are needed for the next generation"));
  assert.ok(!sameSentence("Larger rotors are needed.", "Completely different words here now"));
});

test("compareContexts: recovered, mislinked, unverified", () => {
  const goldRefs = [{ key: "b0" }, { key: "b1" }];
  const gold = [
    { key: "b0", sentence: "Larger rotors are needed for the next generation of turbines." },
    { key: "b1", sentence: "Fatigue loads depend on the tower mode shape and damping." },
  ];
  const entries = [{ text: "e0" }, { text: "e1" }];
  const matching = new Map([[0, { key: "b0" }], [1, { key: "b1" }]]);
  const node = [
    { entry: 0, sentence: "Larger rotors are needed for the next generation of turbines [1]." },
    { entry: 0, sentence: "Fatigue loads depend on the tower mode shape and damping [1]." }, // wrong link
    { entry: 1, sentence: "A sentence that gold never had at all in its list." },
  ];
  const r = compareContexts(goldRefs, gold, entries, matching, node);
  assert.deepEqual([r.recovered, r.refMatchedMissed, r.correct, r.mislinked, r.unverified], [1, 1, 1, 1, 1]);
});
