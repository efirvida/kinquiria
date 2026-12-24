import assert from "node:assert/strict";
import { test } from "node:test";
import { proposeFromVocabulary } from "./vocabulary-matches.js";

const group = (normalForm: string, sourceCount = 1) => ({
  normalForm,
  sourceCount,
  labels: [{ label: normalForm, sourceCount }],
});
const formsOf = (subjects: Parameters<typeof proposeFromVocabulary>[1], ...forms: string[]) =>
  proposeFromVocabulary(
    "V",
    subjects,
    forms.map((form) => group(form)),
  ).map((draft) => draft.forms);

test("a subject matches by normal form: capitals, hyphens and plurals of its names do not matter", () =>
  assert.deepEqual(
    formsOf(
      [{ label: "Cohesive-Zone Models", others: ["Barenblatt models"] }],
      "cohesive zone model",
      "barenblatt model",
    ),
    [["cohesive zone model", "barenblatt model"]],
  ));

test("a keyword that is the name of its subject, or that two subjects claim, proposes nothing", () => {
  assert.deepEqual(formsOf([{ label: "Fatigue", others: ["Wear-out"] }], "fatigue"), []);
  assert.deepEqual(
    formsOf(
      [
        { label: "Fatigue of materials", others: ["fatigue"] },
        { label: "Medical fatigue", others: ["fatigue"] },
      ],
      "fatigue",
    ),
    [],
  );
});

test("a name the library lacks comes first, marked as the one accepting adds", () => {
  const [draft] = proposeFromVocabulary(
    "V",
    [{ code: "1", label: "Fatigue of materials", others: ["fatigue"] }],
    [group("fatigue", 4)],
  );
  assert.deepEqual(draft?.forms, ["fatigue of material", "fatigue"]);
  assert.deepEqual(draft?.sourceCounts, [0, 4]);
  assert.deepEqual(draft?.vocabulary, { name: "V", code: "1", adds: "fatigue of material" });
});
