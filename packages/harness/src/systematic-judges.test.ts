import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readAnswer } from "@kinquiria/core";
import { hashText } from "@kinquiria/library";
import { judgeEach } from "./discover-screen.js";
import { type NewRun, recordRun } from "./discover-store.js";
import { questionOf, readForReview } from "./systematic-judges.js";
import {
  attachRun,
  createSystematic,
  decide,
  decisions,
  type ProtocolText,
  standing,
  suggestion,
} from "./systematic-store.js";

const protocol = (readers: ProtocolText["readers"]): ProtocolText => ({
  question: "Do cohesive-zone models predict the fatigue life of bonded joints?",
  criteria: [
    { id: "I1", kind: "include", text: "Studies fatigue of bonded joints" },
    { id: "E1", kind: "exclude", text: "Not about bonded joints" },
  ],
  fields: [],
  readers,
  search: { query: "fatigue", providers: ["openalex"] },
});
const WORKS = [
  {
    title: "Fatigue of bonded joints under spectrum loading",
    abstract: "Bonded joints were cycled.",
  },
  {
    title: "Fatigue of bolted joints in humid air",
    abstract: "Bolted joints were cycled at 85 % humidity.",
  },
  { title: "A progress report on joints" },
];
function found(fields: {
  title: string;
  abstract?: string;
}): NewRun["queries"][number]["works"][number] {
  const raw = JSON.stringify(fields);
  return {
    ...fields,
    year: "2023",
    provider: "openalex",
    entry: {
      position: 0,
      raw,
      rawHash: hashText(raw),
      fields: { ...fields, year: "2023" },
      problems: [],
    },
    format: "provider-json",
    adapterVersion: "test",
    payloadHash: hashText(raw),
  };
}
async function withReview(
  readers: ProtocolText["readers"],
  check: (workspace: string, id: string, keys: readonly string[]) => Promise<void>,
): Promise<void> {
  const workspace = await mkdtemp(join(tmpdir(), "systematic-judges-"));
  try {
    const run = recordRun(workspace, {
      ts: "2026-12-25T10:00:00.000Z",
      origin: "person",
      queries: [
        { query: "fatigue", providers: ["openalex"], coverage: [], works: WORKS.map(found) },
      ],
    });
    const { id } = createSystematic(
      workspace,
      { name: "Joints", protocol: protocol(readers) },
      { by: "ana", now: new Date("2026-12-25T10:00:00.000Z") },
    );
    attachRun(workspace, id, run.id);
    await check(workspace, id, run.keys);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}
/** A judge that answers by the title it was shown. */
const judge = (answers: Record<string, unknown>) => {
  const seen: string[] = [];
  return {
    seen,
    complete: async (_system: string, user: string) => {
      seen.push(user);
      const title = Object.keys(answers).find((word) => user.includes(`Title: ${word}`));
      return JSON.stringify(answers[title ?? ""] ?? { outcome: "unclear", reason: "Not enough." });
    },
  };
};
const context = {
  model: "test-model",
  places: [],
  now: () => new Date("2026-12-25T12:00:00.000Z"),
};

test("an exclusion names a reason of the protocol and its words; without them, twice, the work is not read", () =>
  withReview("one", async (workspace, id) => {
    const asked = judge({
      "Fatigue of bonded": { outcome: "exclude", reason: "No." },
      "Fatigue of bolted": { outcome: "exclude", criterion: "E9", quote: "Bolted", reason: "No." },
    });
    const result = await readForReview(
      { workspace, review: id, stage: "abstract", concurrency: 1 },
      { ...context, complete: asked.complete },
    );
    assert.deepEqual([result.read, result.failed, asked.seen.length], [1, 2, 5]);
    assert.equal(result.failures?.length, 2);
    assert.match(result.failures?.[0]?.work ?? "", /^Fatigue of bonded/);
    assert.match(
      result.failures?.[0]?.why ?? "",
      /not in the format: .*\$\.criterion: is required/,
    );
    assert.match(asked.seen[1] ?? "", /\$\.criterion: is required to exclude/);
    assert.match(asked.seen[3] ?? "", /\$\.criterion: must be one of E1/);
  }));

test("every value of the protocol is owed: a missing one, or one of another kind, goes back to the model", () => {
  const question = questionOf(
    {
      ...protocol("one"),
      version: 1,
      fields: [
        { id: "F1", name: "Species", kind: "number" },
        { id: "F2", name: "Rate", kind: "choice", choices: ["basal", "field"] },
      ],
    } as never,
    "full",
  );
  const wrong = (values: unknown, more = {}) =>
    readAnswer(
      question,
      JSON.stringify({ outcome: "include", reason: "It is.", values, ...more }),
    ).problems?.map(({ path, message }) => `${path} ${message}`);
  const species = { field: "F1", value: "626", quote: "626 mammals", page: 2 };
  assert.equal(wrong([species, { field: "F2" }]), undefined);
  assert.deepEqual(wrong([species]), ["$.values has no entry for F2"]);
  assert.deepEqual(
    wrong([
      { ...species, value: "many" },
      { field: "F2", value: "basal" },
    ]),
    ["$.values[0] Species is a number.", "$.values[1] A value needs the sentence that shows it."],
  );
  assert.match(wrong([species, { field: "F9" }])?.[0] ?? "", /must be one of F1, F2/);
  // Asked twice and still wrong, what is good of it is kept: one value does not take the others with it.
  const good = (values: unknown, more = {}) =>
    readAnswer(
      question,
      JSON.stringify({ outcome: "include", reason: "It is.", values, ...more }),
    ).good?.values?.map(({ field }) => field);
  assert.deepEqual(good([species, { field: "F2", value: "basal" }]), ["F1"]);
  assert.deepEqual(good([{ ...species, value: "many" }, { field: "F2" }]), ["F2"]);
  assert.equal(good([species], { outcome: "exclude" }), undefined);
  // Nobody reads the values of a work that is left out.
  assert.equal(wrong([], { outcome: "exclude", criterion: "E1", quote: "bolts" }), undefined);
});

test("what is wrong with some values, twice, is told with the work, and the others are kept", async () => {
  const asked: string[] = [];
  const kept: unknown[] = [];
  const question = questionOf(
    {
      ...protocol("one"),
      version: 1,
      fields: [
        { id: "F1", name: "Species", kind: "number" },
        { id: "F2", name: "Rate", kind: "number" },
      ],
    } as never,
    "full",
  );
  await judgeEach(["a work"], {
    concurrency: 1,
    signal: new AbortController().signal,
    question,
    ask: (item) => item,
    complete: async (_system, user) => {
      asked.push(user);
      return JSON.stringify({ outcome: "include", reason: "It is.", values: [{ field: "F1" }] });
    },
    answered: (_item, said, why) => void kept.push(said.values, why),
    failed: () => assert.fail("one missing value does not lose the work"),
    unavailable: "",
  });
  assert.equal(asked.length, 2);
  assert.deepEqual(kept[0], [{ field: "F1" }]);
  assert.match(String(kept[1]), /has no entry for F2/);
});

test("with no reason to exclude in the protocol, the judge is not offered to exclude", () => {
  const { criteria } = protocol("one");
  const only = {
    ...protocol("one"),
    version: 1,
    criteria: criteria.filter(({ kind }) => kind === "include"),
  } as never;
  for (const stage of ["abstract", "full"] as const) {
    const schema = JSON.stringify(questionOf(only, stage).format.schema);
    assert.doesNotMatch(schema, /"exclude"|"criterion"/);
    assert.match(schema, /"include".*"unclear"/);
  }
});

test("each work is read alone with the protocol; an exclusion without its words in the abstract is not one", () =>
  withReview("one", async (workspace, id, [first = "", second = "", third = ""]) => {
    const asked = judge({
      "Fatigue of bonded": {
        outcome: "include",
        quote: "bonded joints were cycled",
        reason: "It is about them.",
      },
      "Fatigue of bolted": {
        outcome: "exclude",
        criterion: "E1",
        quote: "Bolted joints  were cycled",
        reason: "Its joints are bolted.",
      },
      "A progress report": {
        outcome: "exclude",
        criterion: "E1",
        quote: "words that are nowhere",
        reason: "It is not about them.",
      },
    });
    const result = await readForReview(
      { workspace, review: id, stage: "abstract" },
      { ...context, complete: asked.complete },
    );
    assert.deepEqual(result, {
      review: id,
      stage: "abstract",
      read: 3,
      include: 1,
      exclude: 1,
      unclear: 1,
      failed: 0,
      skipped: 0,
      remaining: 0,
    });
    assert.equal(asked.seen.length, 3);
    for (const user of asked.seen) {
      assert.match(user, /- E1: Not about bonded joints/);
      assert.equal(user.match(/^Title: /gm)?.length, 1);
    }
    assert.match(asked.seen[2] ?? "", /Abstract: not available/);
    const records = decisions(workspace, id, "abstract");
    // What the agent says is a proposal: nothing is closed.
    assert.deepEqual(
      [first, second, third].map((key) => standing(records.get(key))),
      ["todo", "todo", "todo"],
    );
    assert.equal(suggestion(records.get(second))?.criterion, "E1");
    assert.equal(suggestion(records.get(second))?.quote, "Bolted joints  were cycled");
    assert.equal(suggestion(records.get(second))?.model, "test-model");
    assert.equal(suggestion(records.get(second))?.version, 1);
    assert.equal(suggestion(records.get(third))?.verdict, "unclear");
    assert.match(suggestion(records.get(third))?.reason ?? "", /words that are not in the text/);
    // Read once: a second call reads nothing again.
    assert.equal(
      (
        await readForReview(
          { workspace, review: id, stage: "abstract" },
          { ...context, complete: asked.complete },
        )
      ).skipped,
      3,
    );
  }));

test("alone, the agent reads what the person has not decided; as second reader it reads everything, blind", () =>
  withReview("one", async (workspace, id, [first = ""]) => {
    decide(
      workspace,
      id,
      "abstract",
      first,
      { outcome: "include" },
      { by: "person" },
      new Date("2026-12-25T11:00:00.000Z"),
    );
    const asked = judge({});
    const result = await readForReview(
      { workspace, review: id, stage: "abstract", limit: 1 },
      { ...context, complete: asked.complete },
    );
    assert.deepEqual([result.read, result.skipped, result.remaining], [1, 1, 1]);
  }).then(() =>
    withReview("agent", async (workspace, id, [first = ""]) => {
      decide(
        workspace,
        id,
        "abstract",
        first,
        { outcome: "include" },
        { by: "person" },
        new Date("2026-12-25T11:00:00.000Z"),
      );
      const asked = judge({
        "Fatigue of bonded": {
          outcome: "exclude",
          criterion: "E1",
          quote: "Bonded joints were cycled.",
          reason: "It is not about them.",
        },
      });
      const result = await readForReview(
        { workspace, review: id, stage: "abstract" },
        { ...context, complete: asked.complete },
      );
      assert.equal(result.read, 3);
      assert.ok(
        asked.seen.every((user) => !/include|decided|person/i.test(user.split("\n\n")[1] ?? "")),
      );
      assert.equal(standing(decisions(workspace, id, "abstract").get(first)), "conflict");
    }),
  ));
