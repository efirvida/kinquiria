import assert from "node:assert/strict";
import { test } from "node:test";
import { choice, fields, words } from "./message-format.js";
import {
  askForData,
  type DataQuestion,
  NotInFormat,
  reportIn,
  withFormat,
} from "./model-answer.js";

test("the object of an answer is read, also when it is closed badly", () => {
  const said = { answer: "no", reason: 'It says "maybe", {not} more' };
  for (const text of [
    JSON.stringify(said),
    `Here it is:\n\`\`\`json\n${JSON.stringify(said, null, 2)}\n\`\`\``,
    `${JSON.stringify(said).slice(0, -1)},"}\n`,
    `${JSON.stringify(said).slice(0, -1)},}`,
    `{"answer":"no","reason":"one "wrong" quote"}\n\nCorrected:\n\n${JSON.stringify(said)}`,
  ])
    assert.deepEqual(reportIn(text), said, text);
  assert.deepEqual(reportIn('{"rows":[["a",""],["b","c","]]}'), {
    rows: [
      ["a", ""],
      ["b", "c"],
    ],
  });
});

test("words that are not an object are no answer", () => {
  for (const text of ["", "I would say yes", "[1]", '{"answer":', "} {", '"no"'])
    assert.equal(reportIn(text), text);
});

const QUESTION: DataQuestion<{ answer: "yes" | "no"; quote?: string }> = {
  instruction: "Say yes or no.",
  format: fields({ answer: choice(["yes", "no"]) }, { quote: words(20) }),
  also: ({ answer, quote }) =>
    answer === "yes" && quote === undefined
      ? [{ path: "$.quote", message: "is required with yes" }]
      : [],
};
/** A model that gives these answers in turn, and what it was asked. */
const saying = (...answers: string[]) => {
  const asked: string[] = [];
  return {
    asked,
    ask: async (system: string, user: string) => {
      asked.push(system, user);
      return answers.shift() ?? "";
    },
  };
};

test("a model is asked once when its answer follows the format, which it is given", async () => {
  const model = saying('Here: {"answer":"yes","quote":"it did"}');
  assert.deepEqual(await askForData(QUESTION, "Did it?", model.ask), {
    answer: "yes",
    quote: "it did",
  });
  assert.deepEqual(model.asked, [withFormat("Say yes or no.", QUESTION.format.schema), "Did it?"]);
});

test("it is told what was wrong once; an answer that fails again is not used in part", async () => {
  for (const [first, wrong] of [
    ["I think so", /must be one JSON object/],
    ['{"answer":"maybe"}', /\$\.answer: must be one of yes, no/],
    ['{"answer":"no","sure":true}', /\$\.sure: is not part of the message/],
    ['{"answer":"yes"}', /\$\.quote: is required with yes/],
  ] as const) {
    const model = saying(first, '{"answer":"no"}');
    assert.deepEqual(await askForData(QUESTION, "Did it?", model.ask), { answer: "no" });
    assert.match(model.asked[3] ?? "", /^Did it\?/);
    assert.match(model.asked[3] ?? "", wrong);
    await assert.rejects(
      askForData(QUESTION, "Did it?", saying(first, first, first).ask),
      (error) => {
        assert.ok(error instanceof NotInFormat);
        assert.match(error.message, wrong);
        return true;
      },
    );
  }
});
