import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amount,
  choice,
  fields,
  list,
  messageProblems,
  oneKindOf,
  readMessage,
  recordId,
  whole,
  words,
  wordsOrNone,
  yesNo,
} from "./message-format.js";

const FORMAT = fields(
  { id: recordId(), page: whole(1, 9), relation: choice(["for", "against"]) },
  {
    why: words(10),
    note: wordsOrNone(5),
    share: amount(),
    sure: yesNo(),
    tags: list(words(5), { min: 1, max: 2 }),
  },
);
const RIGHT = { id: "S-1", page: 2, relation: "for" } as const;

test("one declaration is the schema, the type and the check", () => {
  const read = readMessage(FORMAT, { ...RIGHT, note: "", share: 0.5, sure: false, tags: ["a"] });
  assert.equal(read.said?.relation, "for");
  assert.deepEqual(FORMAT.schema.required, ["id", "page", "relation"]);
  assert.equal(FORMAT.schema.additionalProperties, false);
});

test("every limit that the schema says is checked, and says where", () => {
  for (const [value, path, message] of [
    [7, "$", /an object/],
    [{ ...RIGHT, id: "two words" }, "$.id", /must match/],
    [{ ...RIGHT, page: 1.5 }, "$.page", /a whole number/],
    [{ ...RIGHT, page: 10 }, "$.page", /from 1 to 9/],
    [{ ...RIGHT, relation: "maybe" }, "$.relation", /one of for, against/],
    [{ ...RIGHT, why: "  " }, "$.why", /not be empty/],
    [{ ...RIGHT, why: "a".repeat(11) }, "$.why", /at most 10/],
    [{ ...RIGHT, share: Number.NaN }, "$.share", /a number/],
    [{ ...RIGHT, sure: "yes" }, "$.sure", /true or false/],
    [{ ...RIGHT, tags: [] }, "$.tags", /at least 1/],
    [{ ...RIGHT, tags: ["a", "b", "c"] }, "$.tags", /at most 2/],
    [{ ...RIGHT, tags: ["a", 1] }, "$.tags[1]", /a text/],
    [{ ...RIGHT, other: 1 }, "$.other", /not part of the message/],
    [{ id: "S-1", page: 2 }, "$.relation", /is required/],
  ] as const) {
    const [problem, ...more] = messageProblems(FORMAT.schema, value);
    assert.deepEqual([problem?.path, more], [path, []]);
    assert.match(problem?.message ?? "", message);
  }
});

test("one of several kinds is checked as the kind it says it is", () => {
  const PART = oneKindOf({
    claim: { id: recordId() },
    passage: { id: recordId(), page: whole(1, 9) },
  });
  assert.deepEqual(messageProblems(PART.schema, { kind: "claim", id: "C-1" }), []);
  assert.deepEqual(messageProblems(PART.schema, { kind: "passage", id: "S-1" }), [
    { path: "$.page", message: "is required" },
  ]);
  assert.deepEqual(messageProblems(PART.schema, { kind: "picture" }), [
    { path: "$.kind", message: "must be one of claim, passage" },
  ]);
});
