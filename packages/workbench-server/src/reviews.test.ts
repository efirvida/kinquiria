import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { pythonKernelAvailability } from "./kernel.js";
import { seedLedger } from "./ledger-test-fixture.js";
import type { ReviewView } from "./review-methods.js";
import { type Instead, type StandIn, standInModels } from "./review-test-models.js";
import { createWorkbenchServer } from "./server.js";
import { errorOf, type Harness, NOW, withHarness } from "./test-support.js";

const CLAIM = { kind: "claim", id: "C-004" } as const;
const POINTS = "exceeds the baseline by at least 30 %";
const model = (family: string, provider = "p") => ({ provider, id: `${family}-1`, family });
const FAMILIES = [model("alfa"), model("beta"), model("gamma")];

interface Bench extends Harness, StandIn {
  /** Waits until nothing runs, and reads the review. */
  settled(id: string): Promise<ReviewView>;
  /** A panel of three on a claim, proposed and started. */
  panel(): Promise<string>;
}
const bench = (
  run: (bench: Bench) => Promise<void>,
  options: { instead?: Instead; points?: string; pythonKernel?: { python: string } } = {},
) => {
  const models = standInModels(options.points ?? POINTS, options.instead);
  return withHarness(
    async (harness) => {
      const { call, fixture } = harness;
      await seedLedger(fixture.thesisRoot);
      const set = (kind: "conversation" | "reviewing" | "judging", rest: object) =>
        call("routing.set", { scope: "user", kind, ...rest });
      await set("conversation", { model: model("agent") });
      await set("reviewing", { models: FAMILIES });
      await set("judging", { models: FAMILIES.slice(0, 2) });
      const settled = async (id: string) => {
        for (let i = 0; i < 6000; i++) {
          const review = await call("reviews.get", { id });
          if (!review.running) return review;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        throw new Error("the review never settled");
      };
      const panel = async () => {
        const { id } = await call("reviews.create", { subject: CLAIM, level: "panel" });
        await call("reviews.propose", { id });
        await call("reviews.start", { id });
        return id;
      };
      await run(Object.assign(harness, models, { settled, panel }) as Bench);
      assert.equal(models.open, 0, "every session with the models is closed");
    },
    {
      agent: models.agent,
      ...(options.pythonKernel === undefined ? {} : { pythonKernel: options.pythonKernel }),
    },
  );
};
const states = (parts: readonly { state: string }[] | undefined) =>
  (parts ?? []).map((one) => one.state);

test("a panel goes from the proposal to the letter, and a person starts, answers and records it", () =>
  bench(async ({ call, raw, settled, asked, events, fixture }) => {
    const draft = await call("reviews.create", { subject: CLAIM, level: "panel" });
    assert.equal(draft.step, "draft");
    assert.match(draft.subject.title, /fatigue life/);
    assert.match(draft.before?.problem?.text ?? "", /from \{min\} to \{max\}/);
    assert.deepEqual(draft.before?.problem?.values, {
      min: 3,
      max: 5,
      count: draft.reviewers.length,
    });
    assert.equal(asked.length, 0, "creating asks nothing of a model");

    const proposed = await call("reviews.propose", { id: draft.id });
    assert.deepEqual(
      asked.map((one) => [one.part, one.model]),
      [["proposal", "p/agent-1"]],
    );
    assert.deepEqual(
      proposed.reviewers.map((one) => [one.name, one.by.kind === "model" && one.by.model.family]),
      [
        ["Fatigue of adhesives", "alfa"],
        ["Statistics of life data", "beta"],
        ["Metals", "gamma"],
      ],
    );
    assert.deepEqual(
      proposed.judges.map((one) => one.model.family),
      ["alfa", "beta", "alfa"],
    );
    assert.equal(proposed.before?.problem, undefined);
    assert.deepEqual(proposed.before?.calls, { least: 3, most: 9 });
    assert.ok((proposed.before?.tokens?.least ?? 0) > 0);
    assert.match(proposed.participation.words, /3 models of 3 families/);

    await call("reviews.start", { id: draft.id });
    const read = await settled(draft.id);
    assert.equal(read.step, "answers");
    assert.deepEqual(states(read.rounds[0]?.reports), ["done", "done", "done"]);
    assert.equal(read.reports?.length, 3);
    const concerns = read.rounds[0]?.concerns ?? [];
    assert.equal(concerns.length, 6);
    assert.deepEqual(
      concerns.slice(0, 2).map((one) => [one.weight, one.foundIn]),
      [
        ["major", "i1"],
        ["minor", undefined],
      ],
      "a concern that points at nothing is kept and says so",
    );
    const refereed = asked.filter((one) => one.part === "report");
    assert.deepEqual(new Set(refereed.map((one) => one.model)).size, 3);
    for (const { user } of refereed) {
      assert.match(user, /exceeds the baseline/);
      assert.doesNotMatch(user, /agent panel/, "no opinion recorded before is told to a referee");
    }

    await assert.rejects(
      call("reviews.answers.draft", { id: draft.id, concern: "r1-1", also: ["r9-9"] }),
      /no major concern/,
    );
    const { text } = await call("reviews.answers.draft", { id: draft.id, concern: "r1-1" });
    assert.match(text, /limitation/);
    const answers = [{ concern: "r2-1", text: "I added the interval." }];
    const saved = await call("reviews.answers.save", { id: draft.id, answers });
    assert.equal(saved.step, "answers");
    assert.equal(saved.rounds[0]?.answersSentAt, undefined);
    assert.equal(
      (await call("reviews.list", {})).reviews[0]?.toAnswer,
      2,
      "one of three has an answer",
    );
    await call("reviews.answers.send", { id: draft.id, answers });
    const done = await settled(draft.id);
    assert.equal(done.step, "finished");
    assert.deepEqual(states(done.rounds[0]?.secondReports), ["done", "done", "done"]);
    assert.deepEqual(states(done.rounds[0]?.judgments), ["done", "done", "done"]);
    assert.deepEqual(
      done.outcome?.open.map((one) => [one.id, one.heldBy, one.judgments.length]),
      [["r1-1", ["r1", "r2", "r3"], 3]],
    );
    assert.equal(done.outcome?.settled.length, 2);
    assert.equal(done.outcome?.notJudged.length, 3);
    assert.equal(done.used.tokens, 100 * asked.length);
    assert.ok(Math.abs((done.used.cost ?? 0) - 0.01 * asked.length) < 1e-9);
    assert.ok(events.some((one) => one.event === "review.changed"));

    const recorded = await call("reviews.record", { id: draft.id });
    assert.equal(
      recorded.recorded?.checks.length,
      9,
      "three reports, three who hold it, three judges",
    );
    const claim = await call("ledger.claim", { id: "C-004" });
    const mine = claim.checks.filter((one) => one.id.startsWith("R-0001"));
    assert.equal(mine.length, 9);
    assert.ok(mine.every((one) => one.dimension === "methodological-assessment" && one.current));
    assert.equal(
      claim.states["methodological-assessment"],
      "fail",
      "an open concern stays in view",
    );
    assert.equal(errorOf(await raw("reviews.record", { id: draft.id })).code, "rejected");
    assert.deepEqual(
      (await call("reviews.list", { subject: CLAIM })).reviews.map((one) => [one.id, one.open]),
      [["R-0001", 1]],
    );
    assert.deepEqual((await call("reviews.list", { subject: { ...CLAIM, id: "x" } })).reviews, []);

    const file = join(layoutPath(fixture.projectDir, "reviews"), "R-0001", "review.json");
    assert.match(readFileSync(file, "utf8"), /"schema": "kinquiria.review\/1"/);
    const { text: kept } = await call("reviews.text", { id: draft.id, item: "i1" });
    assert.match(kept, /exceeds the baseline/);
  }));

test("a second look and a review end with their reports; the models of Settings are spread", () =>
  bench(async ({ call, settled, asked }) => {
    const look = await call("reviews.create", { subject: CLAIM, level: "second_look" });
    assert.equal(look.reviewers.length, 1);
    assert.match(look.participation.words, /one opinion/);
    await call("reviews.start", { id: look.id });
    assert.equal((await settled(look.id)).step, "finished");
    assert.equal(asked.length, 1);

    const review = await call("reviews.create", { subject: CLAIM, level: "review" });
    assert.deepEqual(
      review.reviewers.map((one) => one.by.kind === "model" && one.by.model.family),
      ["alfa", "beta", "gamma"],
    );
    await call("reviews.start", { id: review.id });
    const done = await settled(review.id);
    assert.equal(done.step, "finished");
    assert.deepEqual(done.outcome?.agreed, [
      { question: "design", holds: "partly" },
      { question: "analysis", holds: "yes" },
    ]);
    assert.equal(done.outcome?.open.length, 3);
    assert.equal(done.revision?.allowed, false);
  }));

test("a reviewer that fails and one that answers out of shape are missing, never invented, and are asked again", () => {
  let broken = true;
  return bench(
    async ({ call, settled, panel, asked, fixture }) => {
      const id = await panel();
      const review = await settled(id);
      assert.equal(review.step, "reports", "one report is not a panel");
      assert.deepEqual(states(review.rounds[0]?.reports), ["done", "missing", "missing"]);
      const [, failed, invalid] = review.rounds[0]?.reports ?? [];
      assert.equal(failed?.reason, "The model failed to answer.");
      assert.match(invalid?.reason ?? "", /valid answer.*\$\.claimed is required/);
      assert.equal(invalid?.tokens, 200, "it was asked twice, and both count");
      assert.equal(
        review.reports,
        undefined,
        "the one report is not shown while others are awaited",
      );
      assert.ok(
        existsSync(join(layoutPath(fixture.projectDir, "reviews"), id, "invalid")),
        "the invalid answers are kept",
      );
      assert.equal(review.resumable, "missing");
      broken = false;
      const before = asked.length;
      await call("reviews.resume", { id });
      const again = await settled(id);
      assert.equal(again.step, "answers");
      assert.equal(asked.length - before, 2, "only the missing ones are asked");
      assert.equal(again.resumable, undefined);
    },
    {
      instead: ({ part, model: name }) =>
        part !== "report" || !broken
          ? undefined
          : name === "p/beta-1"
            ? new Error("The model failed to answer.")
            : name === "p/gamma-1"
              ? { score: 9 }
              : undefined,
    },
  );
});

test("cancel stops the calls, keeps what came and ends the review", () =>
  bench(
    async ({ call, raw, panel, settled }) => {
      const id = await panel();
      for (let i = 0; i < 100; i++) {
        const now = await call("reviews.get", { id });
        if (states(now.rounds[0]?.reports).includes("done")) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const during = await call("reviews.get", { id });
      assert.equal(during.running, true);
      assert.deepEqual(states(during.rounds[0]?.reports), ["done", "reading", "reading"]);
      assert.deepEqual(during.rounds[0]?.concerns, [], "nobody reads a report before all are in");
      const cancelled = await call("reviews.cancel", { id });
      assert.equal(cancelled.step, "cancelled");
      assert.equal(cancelled.running, false);
      assert.deepEqual(states(cancelled.rounds[0]?.reports), ["done", "waiting", "waiting"]);
      assert.equal(errorOf(await raw("reviews.resume", { id })).code, "rejected");
      assert.equal(errorOf(await raw("reviews.cancel", { id })).code, "rejected");
      assert.equal((await settled(id)).step, "cancelled");
    },
    {
      instead: ({ part, model: name, signal }) =>
        part === "report" && name !== "p/alfa-1"
          ? new Promise((_, reject) =>
              signal.addEventListener("abort", () => reject(new Error("stopped"))),
            )
          : undefined,
    },
  ));

test("a review closed with the application in the middle goes on from what was written", () =>
  bench(
    async ({ call, panel, server, fixture }) => {
      const id = await panel();
      for (let i = 0; i < 100; i++) {
        const now = await call("reviews.get", { id });
        if (states(now.rounds[0]?.reports).includes("done")) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      await server.close();

      const later = standInModels(POINTS);
      const reopened = createWorkbenchServer({
        projectDir: fixture.projectDir,
        registry: fixture.registry,
        env: {},
        watch: false,
        now: () => NOW,
        agent: later.agent,
      });
      try {
        const ask = async (method: string) => {
          const response = await reopened.handle({ id: "1", method, params: { id } });
          assert.ok(response.ok, JSON.stringify(response));
          return response.result as ReviewView;
        };
        const found = await ask("reviews.get");
        assert.equal(found.resumable, "interrupted");
        assert.equal(later.asked.length, 0, "nothing is spent until the person asks");
        await ask("reviews.resume");
        let now = await ask("reviews.get");
        for (let i = 0; i < 200 && now.running; i++) {
          await new Promise((resolve) => setTimeout(resolve, 10));
          now = await ask("reviews.get");
        }
        assert.equal(now.step, "answers");
        assert.equal(later.asked.length, 2, "the report that was in is not asked for again");
      } finally {
        await reopened.close();
      }
    },
    {
      instead: ({ part, model: name, signal }) =>
        part === "report" && name !== "p/alfa-1"
          ? new Promise((_, reject) =>
              signal.addEventListener("abort", () => reject(new Error("stopped"))),
            )
          : undefined,
    },
  ));

test("after a revision the same panel sees the open concern and what changed, twice at most", () =>
  bench(
    async ({ call, raw, settled, asked, fixture }) => {
      const main = join(fixture.projectDir, "manuscript/main.tex");
      const { id } = await call("reviews.create", {
        subject: { kind: "manuscript", id: "manuscript/main.tex" },
        level: "panel",
      });
      await call("reviews.propose", { id });
      await call("reviews.start", { id });
      const first = await settled(id);
      assert.equal(first.step, "answers");
      const evidence = first.rounds[0]?.evidence ?? [];
      assert.ok(evidence.some((one) => one.kind === "citation" && one.outcome === "passed"));
      assert.ok(evidence.some((one) => one.kind === "units" && one.outcome === "not_checked"));
      await call("reviews.answers.send", { id, answers: [] });
      const finished = await settled(id);
      assert.equal(finished.revision?.allowed, true);
      assert.match(errorOf(await raw("reviews.revise", { id })).message, /Nothing has changed/);
      assert.equal(errorOf(await raw("reviews.record", { id })).code, "rejected");

      for (const round of [2, 3]) {
        appendFileSync(main, `% a sentence added for round ${round}\n`);
        const revised = await call("reviews.revise", { id });
        assert.equal(revised.step, "answers");
        assert.match(
          revised.rounds.at(-1)?.changes ?? "",
          new RegExp(`\\+ % a sentence added for round ${round}`),
        );
        assert.deepEqual(
          revised.rounds.at(-1)?.concerns.map((one) => one.id),
          ["r1-1"],
        );
        const before = asked.length;
        await call("reviews.answers.send", {
          id,
          answers: [{ concern: "r1-1", text: "Done now." }],
        });
        assert.equal((await settled(id)).step, "finished");
        const second = asked.slice(before);
        assert.deepEqual(
          second.map((one) => one.part),
          ["second", "second", "second", "judge", "judge", "judge"],
          "no first report is written again",
        );
        assert.match(second[0]?.user ?? "", new RegExp(`added for round ${round}`));
      }
      appendFileSync(main, "% once more\n");
      assert.match(errorOf(await raw("reviews.revise", { id })).message, /looked again 2 times/);
    },
    { points: "\\section" },
  ));

test("a person sits on the panel: the report has the same shape, and nobody goes on without it", () =>
  bench(async ({ call, raw, settled }) => {
    const { id } = await call("reviews.create", { subject: CLAIM, level: "panel" });
    const proposed = await call("reviews.propose", { id });
    const profile = { name: "Industry", knows: "Bonded repairs", asks: ["Is it used?"], reads: [] };
    const edited = await call("reviews.edit", {
      id,
      reviewers: [
        ...proposed.reviewers.slice(0, 2),
        { ...profile, by: { kind: "person", name: "Tomás Herrera" } },
        { ...profile, name: "Numerical modelling" },
      ],
    });
    assert.deepEqual(
      edited.reviewers.map((one) => one.id),
      ["r1", "r2", "r4", "r5"],
    );
    assert.equal(edited.participation.people, 1);
    assert.deepEqual(edited.before?.calls, { least: 3, most: 9 });
    await call("reviews.start", { id });
    const waiting = await settled(id);
    assert.equal(waiting.step, "reports");
    assert.deepEqual(states(waiting.rounds[0]?.reports), ["done", "done", "waiting", "done"]);
    assert.equal(waiting.reports, undefined);
    assert.equal(waiting.resumable, undefined, "nothing to ask of a model");

    const text = { holds: "no" as const, text: "It is not." };
    const report = {
      claimed: "x",
      design: text,
      analysis: text,
      otherExplanations: "x",
      missing: "x",
      needed: "x",
      concerns: [
        {
          weight: "major" as const,
          title: "Nobody uses it",
          pointsAt: { kind: "passage" as const, text: "baseline" },
          why: "x",
          settles: "x",
        },
      ],
      cannotJudge: [],
    };
    assert.equal(
      errorOf(await raw("reviews.report", { id, reviewer: "r1", report })).code,
      "invalid_params",
      "nobody writes for a model",
    );
    const all = await call("reviews.report", { id, reviewer: "r4", report });
    assert.equal(all.step, "answers");
    assert.deepEqual(all.reports?.find((one) => one.from === "r4")?.content, report);
    await call("reviews.answers.send", { id, answers: [] });
    assert.deepEqual(states((await settled(id)).rounds[0]?.secondReports), [
      "done",
      "done",
      "waiting",
      "done",
    ]);
    const short = { decisions: [{ concern: "r4-1", stance: "resolved" as const, reason: "x" }] };
    assert.equal(
      errorOf(await raw("reviews.secondReport", { id, reviewer: "r4", report: short })).code,
      "invalid_params",
    );
    await call("reviews.skip", { id, reviewer: "r4" });
    const done = await settled(id);
    assert.equal(done.step, "finished");
    assert.deepEqual(
      done.outcome?.missing.map((one) => [one.from, one.what]),
      [["r4", "second_report"]],
    );
    assert.ok(
      done.outcome?.open.some((one) => one.id === "r4-1"),
      "silence closes nothing",
    );
  }));

test("what cannot be reviewed is refused with words, and nothing is asked", () =>
  bench(async ({ call, raw, asked, fixture }) => {
    const refused = async (subject: object, level = "panel") =>
      errorOf(await raw("reviews.create", { subject, level }));
    assert.equal((await refused({ kind: "claim", id: "C-999" })).code, "not_found");
    assert.equal((await refused({ kind: "data", id: "data/none.csv" })).code, "not_found");
    const long = join(fixture.projectDir, "data", "long.csv");
    writeFileSync(long, "1,2\n".repeat(60_000));
    assert.match((await refused({ kind: "data", id: "data/long.csv" })).message, /too long/);
    assert.equal(errorOf(await raw("reviews.get", { id: "R-9999" })).code, "not_found");
    assert.equal(errorOf(await raw("reviews.get", { id: "../x" })).code, "not_found");

    const { id } = await call("reviews.create", { subject: CLAIM, level: "panel" });
    assert.match(errorOf(await raw("reviews.start", { id })).message, /from 3 to 5/);
    const away = { ...model("delta", "away") };
    const profile = { knows: "x", asks: ["x"], reads: [] };
    await call("reviews.edit", {
      id,
      reviewers: ["a", "b", "c"].map((name) => ({
        name,
        ...profile,
        by: { kind: "model" as const, model: away },
      })),
    });
    const blocked = errorOf(await raw("reviews.start", { id }));
    assert.equal(blocked.code, "agent_unavailable");
    assert.match(blocked.message, /connect away/);
    assert.equal((await call("reviews.get", { id })).step, "draft", "it stays a draft");
    assert.equal(asked.length, 0);
    await call("reviews.discard", { id });
    assert.deepEqual((await call("reviews.list", {})).reviews, []);
  }));

test("two reviewers who read the same work are given one item, which the third is not told of", () =>
  bench(async ({ call, settled }) => {
    const { id } = await call("reviews.create", { subject: CLAIM, level: "panel" });
    const { reviewers } = await call("reviews.propose", { id });
    const work = "thesis:S-0099";
    await call("reviews.edit", {
      id,
      reviewers: reviewers.map((one, i) => ({ ...one, reads: i < 2 ? [work] : [] })),
    });
    await call("reviews.start", { id });
    const items = (await settled(id)).rounds[0]?.frozen.filter((one) => one.title.includes(work));
    assert.deepEqual(
      items?.map((one) => one.only),
      [["r1", "r2"]],
    );
  }));

test("a level chosen while the panel is being proposed stays: the proposal is not put in its place", () =>
  bench(async ({ call, asked }) => {
    const draft = await call("reviews.create", { subject: CLAIM, level: "panel" });
    const proposing = call("reviews.propose", { id: draft.id });
    const chosen = await call("reviews.edit", { id: draft.id, level: "second_look" });
    assert.equal(chosen.level, "second_look");
    const proposed = await proposing;
    assert.equal(asked.length, 1, "the model was asked");
    assert.equal(proposed.level, "second_look");
    assert.deepEqual(proposed.reviewers, chosen.reviewers);
    assert.deepEqual(proposed.judges, []);
    assert.equal((await call("reviews.get", { id: draft.id })).level, "second_look");
  }));

test("a proposal that is no panel is refused, and the draft is as it was", () =>
  bench(
    async ({ call, raw }) => {
      const { id } = await call("reviews.create", { subject: CLAIM, level: "panel" });
      assert.equal(errorOf(await raw("reviews.propose", { id })).code, "rejected");
      const draft = await call("reviews.get", { id });
      assert.deepEqual(draft.reviewers, []);
      assert.equal(draft.used.tokens, 200, "what it cost is counted");
    },
    { instead: () => ({ specialities: [] }) },
  ));

test("the evidence says what the application knows: a run of this version, a quotation, an error in a notebook", () =>
  bench(async ({ call, fixture }) => {
    const folder = join(fixture.projectDir, "analysis");
    writeFileSync(join(folder, "fit.py"), "print(1)\n");
    const evidence = async (kind: "calculation" | "claim", id: string) => {
      const review = await call("reviews.create", { subject: { kind, id }, level: "panel" });
      return review.before;
    };
    const of = (before: ReviewView["before"], kind: string) =>
      before?.evidence?.filter((one) => one.kind === kind).map((one) => one.outcome);
    assert.deepEqual(of(await evidence("calculation", "analysis/fit.py"), "execution"), [
      "not_checked",
    ]);
    const { revision } = await call("files.read2", { path: "analysis/fit.py" });
    const runs = layoutPath(fixture.projectDir, "scriptRuns");
    mkdirSync(join(runs, ".."), { recursive: true });
    const run = {
      run: 1,
      path: "analysis/fit.py",
      at: NOW.toISOString(),
      clean: true,
      status: "ok",
      arguments: "",
      folder: "",
      source: revision,
      wallSeconds: 1,
      files: { via: "python-audit-hook", entries: [{ path: "data/coupons.csv", role: "read" }] },
    };
    writeFileSync(runs, `${JSON.stringify(run)}\n`);
    const known = await evidence("calculation", "analysis/fit.py");
    assert.deepEqual(of(known, "execution"), ["passed"]);
    assert.deepEqual(
      known?.frozen?.map((one) => [one.role, one.title, one.given]),
      [
        ["subject", "analysis/fit.py", "whole"],
        ["data", "data/coupons.csv", "whole"],
      ],
      "what its run read is frozen with it",
    );
    appendFileSync(join(folder, "fit.py"), "print(2)\n");
    assert.deepEqual(of(await evidence("calculation", "analysis/fit.py"), "execution"), [
      "not_checked",
    ]);
    assert.deepEqual(of(await evidence("calculation", "analysis/coupons.ipynb"), "execution"), [
      "failed",
    ]);
    const claim = await evidence("claim", "C-004");
    assert.deepEqual(
      of(claim, "locator"),
      ["passed"],
      "its other evidence is a result, with no page",
    );
    assert.deepEqual(of(claim, "quotation"), ["failed"], "the fixture's quotes are made up");
  }));

const kernel = pythonKernelAvailability();
const python = { skip: kernel.ok ? false : (kernel.reason ?? true) };
const withKernel = { pythonKernel: { python: process.env.KINQUIRIA_PYTHON ?? "python3" } };
test("the calculation is run again before anyone reads, and a known case with it", python, () =>
  bench(async ({ call, settled, fixture, asked }) => {
    const folder = join(fixture.projectDir, "analysis");
    const cell = (source: string, text: string) => ({
      cell_type: "code",
      id: text.replace(/\W/g, ""),
      metadata: {},
      source,
      execution_count: 1,
      outputs: [{ output_type: "stream", name: "stdout", text: `${text}\n` }],
    });
    const notebook = (...cells: object[]) =>
      JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells });
    writeFileSync(
      join(folder, "life.ipynb"),
      notebook(cell("print('ratio', 13 / 10)", "ratio 1.3")),
    );
    writeFileSync(join(folder, "known.py"), "assert abs(2 * 2 - 4) < 0.01\n");
    const { id } = await call("reviews.create", {
      subject: { kind: "calculation", id: "analysis/life.ipynb" },
      level: "second_look",
    });
    const draft = await call("reviews.edit", { id, knownCase: "analysis/known.py" });
    assert.deepEqual(draft.before?.runs, ["analysis/life.ipynb", "analysis/known.py"]);
    const begun = await call("reviews.start", { id });
    assert.equal(begun.step, "evidence");
    assert.equal(begun.running, true);
    assert.equal(asked.length, 0, "nobody reads before the evidence is there");
    const told = async (one: string) => {
      const review = await settled(one);
      assert.equal(review.step, "finished");
      return new Map(
        (review.rounds[0]?.evidence ?? []).map(({ kind, outcome, how }) => [
          kind,
          [outcome, how] as const,
        ]),
      );
    };
    const first = await told(id);
    assert.equal(first.get("reproduction")?.[0], "passed", first.get("reproduction")?.[1]);
    assert.equal(first.get("execution")?.[0], "passed");
    assert.equal(first.get("known_case")?.[0], "passed", first.get("known_case")?.[1]);
    assert.match(asked[0]?.user ?? "", /was run again, whole/, "the reviewer reads it");

    writeFileSync(
      join(folder, "life.ipynb"),
      notebook(cell("print('ratio', 13 / 10)", "ratio 1.4")),
    );
    writeFileSync(join(folder, "known.py"), "assert 2 * 2 == 5\n");
    const other = await call("reviews.create", {
      subject: { kind: "calculation", id: "analysis/life.ipynb" },
      level: "second_look",
    });
    await call("reviews.edit", { id: other.id, knownCase: "analysis/known.py" });
    await call("reviews.start", { id: other.id });
    const second = await told(other.id);
    assert.deepEqual(second.get("reproduction")?.[0], "failed");
    assert.match(second.get("reproduction")?.[1] ?? "", /1 of 1 values are others, by 7.1 %/);
    assert.deepEqual(second.get("known_case")?.[0], "failed");
    assert.match(second.get("known_case")?.[1] ?? "", /AssertionError/);
    assert.match(
      readFileSync(join(folder, "life.ipynb"), "utf8"),
      /ratio 1.4/,
      "the notebook of the person is as it was",
    );
  }, withKernel),
);

test("a review stopped while its calculation runs is cancelled", python, () =>
  bench(async ({ call, fixture }) => {
    writeFileSync(join(fixture.projectDir, "analysis/slow.py"), "import time\ntime.sleep(60)\n");
    const { id } = await call("reviews.create", {
      subject: { kind: "calculation", id: "analysis/slow.py" },
      level: "second_look",
    });
    await call("reviews.start", { id });
    const now = await call("reviews.cancel", { id });
    assert.equal(now.step, "cancelled");
    assert.equal(now.running, false);
  }, withKernel),
);
