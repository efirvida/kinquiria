import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { HttpClient } from "@kinquiria/discovery";
import { checkRetraction } from "./doi-lookup.js";
import { seedLedger } from "./ledger-test-fixture.js";
import type { RetractionTask } from "./methods.js";
import { errorOf, withHarness } from "./test-support.js";

/*
 * Retractions (ADR-0020). Every answer here is invented: Crossref's `updated-by` has the shape its documentation gives, and
 * no live answer with a retraction was ever recorded.
 */
const RETRACTED = "10.5555/thesis.3";
const REF = "thesis:S-0003";
const NOTICE = {
  type: "retraction",
  DOI: "10.5555/notice.1",
  updated: { "date-parts": [[2026, 11, 30]] },
};
/** An earlier correction stands before the retraction, as in the live record of 10.1016/s0140-6736(97)11096-0. */
const CORRECTION = {
  type: "correction",
  DOI: "10.5555/correction.1",
  updated: { "date-parts": [[2026, 3, 6]] },
};

type Says = "yes" | "no" | "unknown" | "down";
/** What each database says about the retraction of `RETRACTED`; every other DOI is known and not retracted. */
function network(says: { crossref: Says; openalex: Says }) {
  const asked: string[] = [];
  const answer = (say: Says, body: unknown) =>
    say === "down"
      ? { status: 503, headers: {}, body: "unavailable" }
      : say === "unknown"
        ? { status: 404, headers: {}, body: "" }
        : { status: 200, headers: {}, body: JSON.stringify(body) };
  const client: HttpClient = {
    async get(url) {
      asked.push(url);
      const about = decodeURIComponent(url).includes(RETRACTED);
      if (url.startsWith("https://api.crossref.org/")) {
        const say = about || says.crossref === "down" ? says.crossref : "no";
        return answer(say, {
          message: say === "yes" ? { "updated-by": [CORRECTION, NOTICE] } : {},
        });
      }
      const say = about || says.openalex === "down" ? says.openalex : "no";
      return answer(say, { results: [{ is_retracted: say === "yes" }] });
    },
  };
  return { client, asked };
}

type Call = Parameters<Parameters<typeof withHarness>[0]>[0]["call"];
async function check(call: Call): Promise<RetractionTask> {
  const { taskId } = await call("library.retractions.start", { libraryId: "thesis" });
  for (;;) {
    const { tasks } = await call("tasks.list", {});
    const task = tasks.find((one) => one.id === taskId) as RetractionTask;
    if (task.state !== "queued" && task.state !== "running") return task;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

test("a check says when each reference was asked about, and a report waits for the person", async () => {
  const net = network({ crossref: "yes", openalex: "no" });
  await withHarness(
    async ({ call, raw, fixture }) => {
      await seedLedger(fixture.thesisRoot);
      const before = await call("library.retractions.preview", { libraryId: "thesis" });
      assert.equal(before.last, undefined);
      assert.ok(before.never > 0);
      const qualifiedRef = REF;

      const task = await check(call);
      assert.equal(task.state, "done");
      assert.equal(task.progress?.counts.reported, 1);
      assert.equal(task.progress?.counts.no_doi, before.skipped);
      const after = await call("library.retractions.preview", { libraryId: "thesis" });
      assert.equal(after.never, before.skipped, "only the ones with no DOI stay not checked");
      assert.ok(after.last);

      const seen = (await call("library.source", { qualifiedRef })).metadata.retraction;
      assert.deepEqual(
        { ...seen, asOf: "" },
        {
          reported: true,
          by: ["crossref"],
          silent: ["openalex"],
          asOf: "",
          on: "2026-11-30",
          notice: "10.5555/notice.1",
          notices: [{ kind: "correction", doi: "10.5555/correction.1", on: "2026-03-06" }],
          mark: "reported",
        },
      );
      const { pending } = await call("library.retractions.list", {});
      assert.deepEqual(
        pending.map((one) => one.qualifiedRef),
        [qualifiedRef],
      );

      // Rejecting says why, and is not asked again by the same source; another one asks again.
      const decide = (params: object) =>
        raw("library.retractions.decide", { qualifiedRef, ...params } as never);
      assert.equal(errorOf(await decide({ decision: "rejected" })).code, "rejected");
      await call("library.retractions.decide", {
        qualifiedRef,
        decision: "rejected",
        reason: "The notice is about another version.",
      });
      assert.deepEqual((await call("library.retractions.list", {})).pending, []);
      const kept = (await call("library.source", { qualifiedRef })).metadata.retraction;
      assert.equal(kept?.mark, undefined);
      assert.equal(kept?.decision?.reason, "The notice is about another version.");
      await check(call);
      assert.deepEqual((await call("library.retractions.list", {})).pending, []);
      assert.equal(errorOf(await decide({ decision: "accepted" })).code, "rejected");
    },
    { http: net.client },
  );
});

test("a concern marks the reference with nothing to decide, and a correction is only said", async () => {
  // As publishers write them in Crossref: the case, the hyphens and the words are theirs.
  const updates = [
    { type: "expression-of-concern", DOI: "10.5555/concern.1", updated: NOTICE.updated },
    { type: "Erratum", DOI: "10.5555/erratum.1", updated: CORRECTION.updated },
    { type: "new_version", DOI: "10.5555/version.2", updated: CORRECTION.updated },
  ];
  const says = (concern: boolean): HttpClient => ({
    get: async (url) => ({
      status: 200,
      headers: {},
      body: JSON.stringify(
        url.startsWith("https://api.crossref.org/")
          ? { message: { "updated-by": concern ? updates : updates.slice(1) } }
          : { results: [{ is_retracted: false }] },
      ),
    }),
  });
  for (const concern of [true, false])
    await withHarness(
      async ({ call }) => {
        const task = await check(call);
        assert.equal(task.progress?.counts.reported, 0);
        assert.equal(task.progress?.counts.noticed, task.progress?.counts.checked);
        assert.deepEqual((await call("library.retractions.list", {})).pending, []);
        const seen = (await call("library.source", { qualifiedRef: REF })).metadata.retraction;
        assert.equal(seen?.mark, concern ? "concern" : undefined);
        assert.deepEqual(
          seen?.notices?.map(({ kind, doi }) => [kind, doi]),
          [
            ["correction", "10.5555/erratum.1"],
            ...(concern ? [["concern", "10.5555/concern.1"]] : []),
          ],
        );
        const { rows } = await call("library.sources", { retracted: true });
        assert.equal(rows.length, 0, "a work in doubt is not a retracted one");
      },
      { http: says(concern) },
    );
});

test("accepting a report marks the reference and the claims that rest on it", async () => {
  const net = network({ crossref: "unknown", openalex: "yes" });
  await withHarness(
    async ({ call, fixture }) => {
      await seedLedger(fixture.thesisRoot);
      await check(call);
      const [report] = (await call("library.retractions.list", {})).pending;
      assert.ok(report);
      assert.deepEqual(report.by, ["openalex"]);
      const uses = await call("library.source.uses", { qualifiedRef: report.qualifiedRef });
      assert.equal(uses.claims.length, report.claims);
      await call("library.retractions.decide", {
        qualifiedRef: report.qualifiedRef,
        decision: "accepted",
      });
      const { rows } = await call("library.sources", { libraryId: "thesis", retracted: true });
      assert.deepEqual(
        rows.map((row) => [row.qualifiedRef, row.retraction]),
        [[report.qualifiedRef, "retracted"]],
      );
      const { metadata } = await call("library.source", { qualifiedRef: report.qualifiedRef });
      assert.equal(metadata.retraction?.decision?.byYou, true);
      for (const { id } of uses.claims) {
        const { claims } = await call("ledger.claims", {});
        assert.equal(claims.find((claim) => claim.id === id)?.retracted, true, id);
      }
    },
    { http: net.client },
  );
});

test("a database that fails is a failure, and an answer of the other one is kept", async () => {
  const down = network({ crossref: "down", openalex: "down" });
  await withHarness(
    async ({ call }) => {
      const task = await check(call);
      assert.equal(task.state, "failed");
      assert.match(task.error ?? "", /503/);
      assert.equal(
        (await call("library.retractions.preview", { libraryId: "thesis" })).last,
        undefined,
        "nobody answered, so nothing was checked",
      );
    },
    { http: down.client },
  );
  const half = network({ crossref: "down", openalex: "no" });
  await withHarness(
    async ({ call }) => {
      assert.equal((await check(call)).state, "done");
      const { metadata } = await call("library.source", { qualifiedRef: REF });
      assert.deepEqual(metadata.retraction?.by, ["openalex"]);
    },
    { http: half.client },
  );
});

test("with the network off nothing is asked, and the task says so", () =>
  withHarness(async ({ call, raw }) => {
    const task = await check(call);
    assert.equal(task.state, "failed");
    assert.equal(task.offline, true);
    assert.equal(
      errorOf(await raw("library.retractions.start", { libraryId: "lab-shared" })).code,
      "read_only_library",
    );
  }));

test("library.source.uses says the lines of each manuscript that cite the reference", () =>
  withHarness(async ({ call, fixture }) => {
    const { rows } = await call("library.sources", { libraryId: "thesis" });
    const row = rows[0];
    assert.ok(row);
    const file = join(fixture.projectDir, "main.tex");
    appendFileSync(file, `\nOne \\cite{${row.citeKey}}.\n\nTwo \\cite{${row.citeKey}}.\n`);
    const { passages, manuscripts } = await call("library.source.uses", {
      qualifiedRef: row.qualifiedRef,
    });
    const main = passages.find(({ path }) => path === "main.tex");
    assert.ok((main?.lines.length ?? 0) >= 2, JSON.stringify(passages));
    assert.deepEqual(
      manuscripts,
      passages.map(({ path }) => path),
    );
  }));

test("a work whose title says that it was retracted is reported, with no notice to name", async () => {
  const titled = (title: string): HttpClient => ({
    get: async (url) =>
      url.startsWith("https://api.crossref.org/")
        ? { status: 200, headers: {}, body: JSON.stringify({ message: { title: [title] } }) }
        : { status: 404, headers: {}, body: "" },
  });
  for (const [title, reported] of [
    ["RETRACTED: A model of crack growth", true],
    ["Retracted Article: A model of crack growth", true],
    ["WITHDRAWN: A model of crack growth", true],
    ["Retraction: A model of crack growth", false],
    ["Retracted articles: a survey", false],
    ["Withdrawn patients in trials", false],
  ] as const)
    assert.deepEqual(
      await checkRetraction("10.5555/titled.1", titled(title)),
      { status: "answered", answers: [{ provider: "crossref", reported }] },
      title,
    );
});

const DAY = 24 * 60 * 60 * 1000;
const FAST = { first: 5, every: 5 };
const automatic = async (call: Call) =>
  ((await call("tasks.list", {})).tasks as RetractionTask[]).filter(
    (one) => one.kind === "retraction_check" && one.automatic === true,
  );
const settled = async (call: Call) => {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 40));
    const tasks = await automatic(call);
    if (tasks.every(({ state }) => state !== "queued" && state !== "running")) return tasks;
  }
};

test("the references are asked about by themselves, and again only when a month has passed", async () => {
  const net = network({ crossref: "yes", openalex: "no" });
  let now = Date.UTC(2026, 9, 1);
  await withHarness(
    async ({ call }) => {
      const [first, ...more] = await settled(call);
      assert.equal(first?.state, "done");
      assert.equal(more.length, 0, "once");
      const { pending } = await call("library.retractions.list", {});
      assert.deepEqual(
        pending.map((one) => one.qualifiedRef),
        [REF],
        "a report waits for the person, as when they ask",
      );
      const asked = net.asked.length;
      assert.ok(asked > 0);

      now += 29 * DAY;
      assert.equal((await settled(call)).length, 1);
      assert.equal(net.asked.length, asked);

      now += 2 * DAY;
      assert.equal((await settled(call)).length, 2);
      assert.equal(net.asked.length, 2 * asked, "every one again");

      await call("settings.set", { scope: "user", key: "library.retractions", value: false });
      now += 40 * DAY;
      assert.equal((await settled(call)).length, 2, "turned off, nothing is asked");
    },
    { http: net.client, now: () => new Date(now), retractionWatch: FAST },
  );
});

test("when nobody answers, the ones that failed rest for a day and nothing is recorded", async () => {
  const net = network({ crossref: "down", openalex: "down" });
  let now = Date.UTC(2026, 9, 1);
  await withHarness(
    async ({ call }) => {
      const before = await call("library.retractions.preview", {});
      const tasks = await settled(call);
      assert.ok(tasks.length > 0 && tasks.every(({ state }) => state === "failed"));
      assert.ok(tasks.every(({ progress }) => (progress?.done ?? 0) <= 3));
      assert.deepEqual(await call("library.retractions.preview", {}), before);
      // Every reference had its turn, and none has a second one on the same day.
      let count = tasks.length;
      for (;;) {
        const next = (await settled(call)).length;
        if (next === count) break;
        count = next;
      }
      const asked = net.asked.length;
      await settled(call);
      assert.equal(net.asked.length, asked);
      now += DAY + 1;
      await settled(call);
      assert.ok(net.asked.length > asked);
    },
    { http: net.client, now: () => new Date(now), retractionWatch: FAST },
  );
});

test("nothing is asked by itself where the network is not granted", async () => {
  await withHarness(
    async ({ call }) => {
      assert.deepEqual(await settled(call), []);
    },
    { retractionWatch: FAST },
  );
});
