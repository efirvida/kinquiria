import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { studyPlanTools } from "@kinquiria/harness";
import { planBlocks } from "./from-records.js";
import { recordsWords } from "./records-words.js";
import { createStudyPlan } from "./study-plan.js";
import { errorOf, withHarness } from "./test-support.js";

const PLAN = {
  question: " Does thickness shorten the life? ",
  expects: ["Life falls with thickness", "", "The order of loads matters less"],
  measures: "Cycles to failure, 24 joints",
  analysis: "A log-linear fit",
  excludes: "",
  wrong: "The intervals overlap",
};

test("a plan is a draft until it is fixed; then it changes with a new version and its reason", async () => {
  await withHarness(async ({ call, raw }) => {
    const none = await call("plan.read", {});
    assert.deepEqual(none, { results: 0, versions: [], found: [], unsaid: [] });
    await call("plan.save", { plan: PLAN });
    // A draft is kept as it was typed.
    assert.deepEqual((await call("plan.read", {})).draft, PLAN);
    assert.equal(
      errorOf(await raw("plan.fix", { plan: { ...PLAN, question: " " } })).code,
      "rejected",
    );
    assert.deepEqual(await call("plan.fix", { plan: PLAN }), { version: 1 });
    const { draft, versions } = await call("plan.read", {});
    assert.equal(draft, undefined);
    assert.equal(versions[0]?.question, "Does thickness shorten the life?");
    assert.equal(versions[0]?.byYou, true);
    assert.deepEqual(
      versions[0]?.expects.map(({ id, text }) => [id, text]),
      [
        ["E-1", "Life falls with thickness"],
        ["E-2", "The order of loads matters less"],
      ],
    );
    assert.equal(errorOf(await raw("plan.save", { plan: PLAN })).code, "rejected");
    const next = { ...PLAN, expects: ["A new one", "Life falls with thickness"] };
    for (const wrong of [{ plan: next }, { plan: PLAN, reason: "None" }])
      assert.equal(errorOf(await raw("plan.fix", wrong)).code, "rejected");
    assert.deepEqual(await call("plan.fix", { plan: next, reason: " Fewer joints " }), {
      version: 2,
    });
    const after = (await call("plan.read", {})).versions;
    assert.deepEqual(
      after.map(({ version, reason, expects }) => [version, reason, expects.map(({ id }) => id)]),
      [
        [2, "Fewer joints", ["E-3", "E-1"]],
        [1, undefined, ["E-1", "E-2"]],
      ],
    );
  });
});

test("a claim says which expectation it answers, or that it was found on the way", async () => {
  await withHarness(async ({ call, raw }) => {
    const early = await raw("ledger.claim.save", { text: "Life falls", plan: "E-1" });
    assert.equal(errorOf(early).code, "rejected");
    // What was refused left no draft behind.
    assert.equal((await call("ledger.claims", {})).claims.length, 0);
    await call("plan.fix", { plan: PLAN });
    const { id } = await call("ledger.claim.save", { text: "Life falls", plan: "E-1" });
    const other = (await call("ledger.claim.save", { text: "Colour matters", plan: "found" })).id;
    const silent = (await call("ledger.claim.save", { text: "Something else" })).id;
    assert.equal(
      errorOf(await raw("ledger.claim.save", { id, text: "x", plan: "E-9" })).code,
      "not_found",
    );
    const read = await call("plan.read", {});
    assert.deepEqual(read.versions[0]?.expects[0]?.claims, [{ id, text: "Life falls" }]);
    assert.deepEqual(read.found, [{ id: other, text: "Colour matters" }]);
    assert.deepEqual(read.unsaid, [{ id: silent, text: "Something else" }]);
    const { claims } = await call("ledger.claims", {});
    assert.deepEqual(new Map(claims.map((one) => [one.id, one.plan])).get(id), "planned");
    const { plan } = await call("ledger.claim", { id });
    assert.equal(plan?.is, "planned");
    assert.equal(plan?.expects, "Life falls with thickness");
    assert.equal(plan?.since, read.versions[0]?.at);
    assert.equal(plan?.late, undefined);
    // An expectation that left the plan still says when it was in it.
    await call("plan.fix", { plan: { ...PLAN, expects: [] }, reason: "Too few" });
    assert.equal((await call("ledger.claim", { id })).plan?.expects, "Life falls with thickness");
    // A save that says nothing of the plan changes nothing of it, and an empty one takes it back.
    await call("ledger.claim.save", { id, text: "Life falls fast" });
    assert.equal((await call("ledger.claim", { id })).plan?.is, "planned");
    await call("ledger.claim.save", { id, text: "Life falls fast", plan: "" });
    assert.equal((await call("ledger.claim", { id })).plan, undefined);
  });
});

test("the plan says what was kept before it, and a damaged file is not written over", async () => {
  await withHarness(async ({ fixture: { projectDir } }) => {
    let day = 1;
    const kept = ["2026-01-02T00:00:00.000Z", "2026-01-05T00:00:00.000Z"];
    const plan = createStudyPlan({
      projectDir,
      now: () => new Date(Date.UTC(2026, 0, day)),
      person: () => "person",
      keptAt: () => kept,
      changed: () => {},
    });
    day = 3;
    plan.fix({ plan: PLAN });
    day = 6;
    plan.fix({ plan: { ...PLAN, expects: [...PLAN.expects, "Late idea"] }, reason: "A new idea" });
    const { versions } = plan.read([]);
    assert.deepEqual(
      versions.map(({ results }) => results),
      [2, 1],
    );
    plan.mark("C-001", "E-1");
    plan.mark("C-002", "E-3");
    assert.equal(plan.of("C-001", [kept[1] as string])?.late, undefined);
    assert.equal(plan.of("C-001", kept)?.late, true);
    assert.equal(plan.of("C-002", [kept[1] as string])?.late, true);
    const words = recordsWords("en");
    const told = planBlocks({ versions }, { words, day: (at) => at.slice(0, 10) });
    assert.deepEqual(told.slice(0, 2), [
      {
        text: "The plan of the study was fixed on 2026-01-03, when 1 result had been kept already.",
      },
      { text: "It was changed on 2026-01-06. The reason given: A new idea" },
    ]);
    const answer = await studyPlanTools(async () => plan.read([]))[0]?.execute({});
    assert.match(JSON.stringify(answer), /fixed/);

    const file = join(projectDir, ".kinquiria/study-plan.json");
    const damaged = readFileSync(file, "utf8").slice(0, 40);
    writeFileSync(file, damaged);
    assert.throws(() => plan.read([]), /cannot be read/);
    assert.throws(() => plan.fix({ plan: PLAN }), /cannot be read/);
    assert.equal(readFileSync(file, "utf8"), damaged);
  });
});
