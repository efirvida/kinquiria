import assert from "node:assert/strict";
import { test } from "node:test";
import { type Evidence, sayIt } from "@kinquiria/core";
import type { Again, RunAgain } from "./results-check.js";
import { comparesByItself, RUN_AGAIN, withRuns } from "./review-again.js";
import { numberFacts } from "./review-facts.js";

const run = (results: readonly Again[], more: Partial<RunAgain> = {}): RunAgain => ({
  path: "fit.py",
  state: "ok",
  seconds: 0.42,
  revision: "sha256:1",
  results,
  ...more,
});
const before: Evidence[] = [
  { id: "e1", kind: "reproduction", what: sayIt(RUN_AGAIN), how: "later", outcome: "not_checked" },
  { id: "e2", kind: "units", what: "The units agree", how: "x", outcome: "not_checked" },
];
const said = (one: RunAgain, reason?: string) =>
  withRuns(
    before,
    { analyses: ["fit.py"], kept: [] },
    {
      runs: reason === undefined ? [one] : [],
      ...(reason === undefined ? {} : { reason }),
      minutes: 30,
      frozen: new Map([["fit.py", "sha256:1"]]),
      compares: false,
    },
  ).find(({ kind }) => kind === "reproduction");

test("a table that is another fails with by how much, and a picture alone does not", () => {
  const table: Again = { name: "Lives", type: "table", outcome: "same" };
  const picture: Again = { name: "S-N", type: "figure", outcome: "different" };
  assert.equal(said(run([table]))?.outcome, "passed");
  assert.match(said(run([table]))?.how ?? "", /in 0\.4 s\. The same: Lives\./);
  assert.equal(said(run([table, picture]))?.outcome, "passed");
  assert.match(said(run([table, picture]))?.how ?? "", /not identical: S-N/);
  assert.equal(said(run([picture]))?.outcome, "not_checked");
  assert.equal(said(run([]))?.outcome, "not_checked");
  assert.match(said(run([], { printed: "b = 0.75" }))?.how ?? "", /It printed: “b = 0\.75”/);
  const moved = said(
    run([{ ...table, outcome: "different", values: 40, changed: 3, most: 0.021 }]),
  );
  assert.equal(moved?.outcome, "failed");
  assert.match(moved?.how ?? "", /Lives: 3 of 40 values are others, by 2.1 % at most/);
  // A line with other words, as a date, is no other number.
  assert.equal(
    said(run([{ name: "cell 1", type: "text", outcome: "different" }]))?.outcome,
    "not_checked",
  );
  assert.equal(said(run([{ ...table, outcome: "absent" }]))?.outcome, "failed");
});

test("what did not run is not checked, with the reason", () => {
  assert.match(said(run([], { state: "stopped" }))?.how ?? "", /not ended after 30 minutes/);
  assert.match(said(run([], { revision: "sha256:2" }))?.how ?? "", /changed after/);
  assert.equal(said(run([]), "No Python here.")?.how, "It could not be run: No Python here.");
  const failed = said(run([], { state: "failed", error: "NameError: x", cell: 3 }));
  assert.equal(failed?.outcome, "failed");
  assert.match(failed?.how ?? "", /in cell 3\. The error: NameError: x/);
});

test("code that compares nothing is not a known case that came out", () => {
  assert.equal(comparesByItself("assert abs(x - 2) < 0.01"), true);
  assert.equal(comparesByItself("np.testing.assert_allclose(a, b)"), true);
  assert.equal(comparesByItself("# assert nothing\nprint(1)"), false);
});

test("wrong arithmetic and units fail; what may have a reason is a question", () => {
  const one = (kind: string, values: Record<string, string>) => ({ kind, values, passages: [] });
  const outcomes = (...found: ReturnType<typeof one>[]) =>
    numberFacts(found).map(({ kind, outcome }) => [kind, outcome]);
  assert.deepEqual(
    outcomes(one("percent_differs", { part: "12", whole: "40", again: "30", written: "35" })),
    [
      ["typed_numbers", "failed"],
      ["units", "not_checked"],
    ],
  );
  assert.deepEqual(
    outcomes(
      one("sizes_differ", { abstract: "120", place: "table", number: "2", other: "118" }),
      one("typed_same", { n: "3" }),
      one("units_same", { n: "2" }),
    ),
    [
      ["typed_numbers", "not_checked"],
      ["typed_numbers", "passed"],
      ["units", "passed"],
    ],
  );
  assert.deepEqual(outcomes(one("unit_differs", { value: "27.4", unit: "MPa", said: "kPa" })), [
    ["units", "failed"],
  ]);
});
