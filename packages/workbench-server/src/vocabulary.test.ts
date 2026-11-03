import assert from "node:assert/strict";
import { test } from "node:test";
import { withHarness } from "./test-support.js";

test("a person binds two spellings into one concept, sees its history, splits it, and the file records who", () =>
  withHarness(async ({ call, raw, events }) => {
    assert.deepEqual((await call("vocabulary.concepts.list", {})).concepts, []);
    for (const label of ["IEA 15 MW reference turbine", "IEA 15 MW reference wind turbine"])
      await call("keywords.manual.create", { label });
    const bound = await call("vocabulary.concept.bind", {
      preferredLabel: "IEA 15 MW reference turbine",
      forms: ["iea 15 mw reference turbine", "iea 15 mw reference wind turbine"],
    });
    assert.equal(bound.created, true);
    const { concepts } = await call("vocabulary.concepts.list", {});
    assert.equal(concepts.length, 1);
    assert.deepEqual(concepts[0]?.forms, [
      "iea 15 mw reference turbine",
      "iea 15 mw reference wind turbine",
    ]);
    assert.match(concepts[0]?.createdBy ?? "", /^human:/);
    assert.match(concepts[0]?.history[0]?.detail ?? "", /Bound 2 forms/);
    assert.ok(events.some((e) => e.event === "vocabulary.changed"));

    const alone = await raw("vocabulary.concept.bind", {
      forms: ["only one"],
      preferredLabel: "x",
    });
    assert.equal(alone.ok, false);

    await call("vocabulary.concept.unbind", {
      conceptId: bound.conceptId,
      form: "iea 15 mw reference wind turbine",
    });
    assert.deepEqual((await call("vocabulary.concepts.list", {})).concepts, []);
  }));
