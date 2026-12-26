import assert from "node:assert/strict";
import { test } from "node:test";
import { answeredFields } from "./model-answer.js";

test("the object of an answer is read, also when it is closed badly", () => {
  const said = { answer: "no", reason: 'It says "maybe", {not} more' };
  for (const text of [
    JSON.stringify(said),
    `Here it is:\n\`\`\`json\n${JSON.stringify(said, null, 2)}\n\`\`\``,
    `${JSON.stringify(said).slice(0, -1)},"}\n`,
    `${JSON.stringify(said).slice(0, -1)},}`,
    `{"answer":"no","reason":"one "wrong" quote"}\n\nCorrected:\n\n${JSON.stringify(said)}`,
  ])
    assert.deepEqual(answeredFields(text), said, text);
  assert.deepEqual(answeredFields('{"rows":[["a",""],["b","c","]]}'), {
    rows: [
      ["a", ""],
      ["b", "c"],
    ],
  });
});

test("words that are not an object are no answer", () => {
  for (const text of ["", "I would say yes", "[1]", '{"answer":', "} {", '"no"'])
    assert.equal(answeredFields(text), undefined, text);
});
