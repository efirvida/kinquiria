import assert from "node:assert/strict";
import { test } from "node:test";
import type { RetractionAnswer, RetractionDecisionRecord } from "./index.js";
import { retractedSourceIds, retractionStandings } from "./index.js";

const check = (ts: string, ...answers: Omit<RetractionAnswer, "sourceId">[]) => ({
  recordVersion: 1 as const,
  id: `RC-${ts}`,
  actor: { id: "app:test" },
  ts,
  answers: answers.map((answer) => ({ sourceId: "S-0001", ...answer })),
});
const decision = (
  decided: "accepted" | "rejected",
  reportedBy: string[],
): RetractionDecisionRecord => ({
  recordVersion: 1,
  id: "RD-0001",
  sourceId: "S-0001",
  decision: decided,
  reason: "why",
  reportedBy,
  actor: { id: "human:test" },
  ts: "2026-12-02",
});
const yes = (provider: string) => ({ provider, reported: true });
const no = (provider: string) => ({ provider, reported: false });

test("nobody asked is no standing, which is not the same as not retracted", () => {
  assert.equal(retractionStandings({}).get("S-0001"), undefined);
  const asked = retractionStandings({ retractionChecks: [check("2026-12-01", no("crossref"))] });
  assert.equal(asked.get("S-0001")?.reported, false);
  assert.equal(asked.get("S-0001")?.pending, false);
});

test("a source that stops reporting has not taken its report back", () => {
  const standing = retractionStandings({
    retractionChecks: [
      check("2026-12-01", yes("crossref"), no("openalex")),
      check("2026-12-08", no("crossref"), no("openalex")),
    ],
  }).get("S-0001");
  assert.deepEqual(
    [standing?.reported, standing?.by, standing?.silent, standing?.asOf],
    [true, ["crossref"], ["openalex"], "2026-12-01"],
  );
});

test("a notice about the work stays published, each one once", () => {
  const concern = { kind: "concern", doi: "10.5555/c", on: "2026-11-01" } as const;
  const correction = { kind: "correction", doi: "10.5555/e", on: "2026-03-01" } as const;
  const standing = retractionStandings({
    retractionChecks: [
      check("2026-12-01", { ...no("crossref"), notices: [concern] }),
      check("2026-12-08", { ...no("crossref"), notices: [concern, correction] }),
      check("2026-12-15", no("crossref")),
    ],
  }).get("S-0001");
  assert.deepEqual(standing?.notices, [correction, concern]);
  assert.equal(standing?.pending, false);
});

test("a reference no source knows any more is not checked, and a report of it stays", () => {
  const gone = { ...check("2026-12-08"), unknown: ["S-0001"] };
  const after = (first: ReturnType<typeof check>) =>
    retractionStandings({ retractionChecks: [first, gone] }).get("S-0001");
  assert.equal(after(check("2026-12-01", no("crossref"))), undefined);
  assert.equal(after(check("2026-12-01", yes("crossref")))?.reported, true);
});

test("a rejection answers the sources that reported it; a later one asks again", () => {
  const first = check("2026-12-01", yes("crossref"), no("openalex"));
  const rejected = [decision("rejected", ["crossref"])];
  const standing = (checks: ReturnType<typeof check>[]) =>
    retractionStandings({ retractionChecks: checks, retractionDecisions: rejected }).get("S-0001");
  assert.equal(standing([first])?.pending, false);
  assert.equal(standing([first, check("2026-12-08", yes("openalex"))])?.pending, true);
});

test("only what a person accepted is retracted", () => {
  const retractionChecks = [check("2026-12-01", yes("crossref"))];
  assert.equal(retractedSourceIds({ retractionChecks }).size, 0);
  const accepted = { retractionChecks, retractionDecisions: [decision("accepted", ["crossref"])] };
  assert.deepEqual([...retractedSourceIds(accepted)], ["S-0001"]);
  assert.equal(retractionStandings(accepted).get("S-0001")?.pending, false);
});
