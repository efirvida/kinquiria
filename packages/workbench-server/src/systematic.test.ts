/** Systematic reviews on the wire (ADR-0019), over a project whose library has the text of one of the works. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import {
  attachRun,
  decide,
  type NewRun,
  readForReview,
  recordRun,
  setCell,
} from "@kinquiria/harness";
import { hashText, recordRetractionCheck } from "@kinquiria/library";
import type { Methods } from "./protocol.js";
import { errorOf, type Harness, withHarness } from "./test-support.js";

const IN_TEXT = "Fixture full text number 1 about wave propagation";
const protocol: Methods["systematic.create"]["params"]["protocol"] = {
  question: "Does adaptive refinement speed up wave solvers?",
  criteria: [
    { id: "I1", kind: "include", text: "Studies wave propagation" },
    { id: "E1", kind: "exclude", text: "Not about waves" },
  ],
  fields: [
    { id: "F1", name: "Method", kind: "text" },
    { id: "F2", name: "Elements", kind: "number" },
  ],
  readers: "agent",
  search: { query: "adaptive mesh", providers: ["openalex"] },
};
const WORKS = [
  {
    title: "Adaptive mesh refinement for wave propagation",
    abstract: "We refine meshes where waves are steep.",
    authors: ["Ada Lovelace", "Alan Turing", "Grace Hopper"],
    doi: "10.5555/thesis.1",
  },
  {
    title: "Soil chemistry of vineyards",
    abstract: "Soils were sampled in vineyards.",
    authors: ["Li Wang"],
  },
  {
    title: "Waves in thin plates",
    abstract: "Plates were excited by waves.",
    authors: ["Li Wang", "Bo Li"],
  },
];
function found(fields: (typeof WORKS)[number]): NewRun["queries"][number]["works"][number] {
  const raw = JSON.stringify(fields);
  return {
    ...fields,
    year: "2021",
    provider: "openalex",
    entry: {
      position: 0,
      raw,
      rawHash: hashText(raw),
      fields: { title: fields.title },
      problems: [],
    },
    format: "provider-json",
    adapterVersion: "test",
    payloadHash: hashText(raw),
  };
}
/** A review with three works found: the search of a test has no network, so its run is recorded here. */
async function withReview(
  run: (h: Harness, id: string, keys: readonly string[]) => Promise<void>,
): Promise<void> {
  await withHarness(async (h) => {
    const { id, search } = await h.call("systematic.create", { name: "Wave solvers", protocol });
    assert.equal(search.status, "offline");
    const stored = recordRun(h.fixture.projectDir, {
      ts: "2026-12-25T10:00:00.000Z",
      origin: "person",
      queries: [
        { query: "adaptive mesh", providers: ["openalex"], coverage: [], works: WORKS.map(found) },
      ],
    });
    attachRun(h.fixture.projectDir, id, stored.id);
    await run(h, id, stored.keys);
  });
}
const agent = { by: "agent", model: "claude-haiku-5-5", promptVersion: "test" } as const;
/** The clock of the server stands at noon: the agent proposes before the person decides, or reads after. */
const at = new Date("2026-10-25T11:00:00.000Z");
const after = new Date("2026-10-25T13:00:00.000Z");

test("a review is made with its protocol, lists its works and counts where each stands", () =>
  withReview(async ({ call, raw, events }, id) => {
    assert.deepEqual((await call("systematic.list", {})).reviews, [
      { id, name: "Wave solvers", waiting: 3 },
    ]);
    const review = await call("systematic.get", { id });
    assert.equal(review.version, 1);
    assert.deepEqual(review.protocol, protocol);
    assert.equal(review.total, 3);
    assert.equal(review.abstract.todo, 3);
    assert.equal(review.reading, false);
    assert.match(review.run ?? "", /^D-/);
    assert.deepEqual(
      review.versions.map(({ version, you, decisions }) => ({ version, you, decisions })),
      [{ version: 1, you: true, decisions: 0 }],
    );
    const { rows, total } = await call("systematic.works", { id, stage: "abstract", show: "todo" });
    assert.equal(total, 3);
    assert.deepEqual(
      rows.map(({ title, meta, ref, suggested }) => ({ title, meta, ref, suggested })),
      [
        {
          title: WORKS[0]?.title,
          meta: "Lovelace et al. · 2021",
          ref: "thesis:S-0001",
          suggested: false,
        },
        { title: WORKS[1]?.title, meta: "Wang · 2021", ref: undefined, suggested: false },
        { title: WORKS[2]?.title, meta: "Wang and Li · 2021", ref: undefined, suggested: false },
      ],
    );
    assert.ok(events.some((event) => event.event === "systematic.changed"));
    assert.equal(errorOf(await raw("systematic.get", { id: "V-9999" })).code, "not_found");
    assert.equal(errorOf(await raw("systematic.get", { id: "../x" })).code, "not_found");
  }));

test("the person decides with a sentence that is there, takes or refuses what the agent proposes, and settles", () =>
  withReview(async ({ call, raw, fixture }, id, [first = "", second = "", third = ""]) => {
    const on = (key: string) => ({ id, stage: "abstract" as const, key });
    // An exclusion needs its reason and its words, and the words must be in the abstract.
    assert.match(
      errorOf(await raw("systematic.decide", { ...on(second), outcome: "exclude" })).message,
      /reason/i,
    );
    assert.match(
      errorOf(
        await raw("systematic.decide", {
          ...on(second),
          outcome: "exclude",
          criterion: "E1",
          quote: "about cheese",
        }),
      ).message,
      /not in the title or the abstract/,
    );
    await call("systematic.decide", {
      ...on(second),
      outcome: "exclude",
      criterion: "E1",
      quote: "soils were  sampled",
    });
    // The agent proposes for the two that wait; one is taken, the other refused.
    decide(fixture.projectDir, id, "abstract", first, { outcome: "include" }, agent, at);
    decide(
      fixture.projectDir,
      id,
      "abstract",
      third,
      { outcome: "exclude", criterion: "E1", quote: "Plates were excited", found: true },
      agent,
      at,
    );
    let waiting = (await call("systematic.works", { id, stage: "abstract", show: "todo" })).rows;
    assert.deepEqual(
      waiting.map(({ suggested, agent: said }) => [suggested, said?.outcome]),
      [
        [true, "include"],
        [true, "exclude"],
      ],
    );
    await call("systematic.accept", on(first));
    await call("systematic.reject", on(third));
    waiting = (await call("systematic.works", { id, stage: "abstract", show: "todo" })).rows;
    assert.deepEqual(
      waiting.map(({ key, suggested }) => [key, suggested]),
      [[third, false]],
    );
    assert.match(errorOf(await raw("systematic.accept", on(third))).message, /suggests nothing/);
    // The person saw the proposal and decided otherwise: that is no disagreement.
    await call("systematic.decide", { ...on(third), outcome: "include" });
    assert.equal((await call("systematic.get", { id })).abstract.conflict, 0);
    // As second reader the agent reads it again, blind, and says otherwise: that is one.
    decide(
      fixture.projectDir,
      id,
      "abstract",
      third,
      { outcome: "exclude", criterion: "E1", quote: "Plates were excited", found: true },
      agent,
      after,
    );
    const [conflict] = (await call("systematic.works", { id, stage: "abstract", show: "conflict" }))
      .rows;
    assert.equal(conflict?.key, third);
    assert.match(
      errorOf(await raw("systematic.settle", { ...on(third), outcome: "include", reason: " " }))
        .message,
      /reason/i,
    );
    await call("systematic.settle", {
      ...on(third),
      outcome: "include",
      reason: "Plates carry waves.",
    });
    const review = await call("systematic.get", { id });
    assert.deepEqual(
      [
        review.abstract.include,
        review.abstract.exclude,
        review.abstract.todo,
        review.abstract.conflict,
      ],
      [2, 1, 0, 0],
    );
    assert.deepEqual(review.abstract.excludedBy, [{ criterion: "E1", count: 1 }]);
    // One of the two included has its text in the library; the other is in none.
    assert.equal(review.noText, 1);
    assert.deepEqual(review.missing, [third]);
    assert.equal(review.full.todo, 1);
    assert.equal(
      (await call("systematic.flow.works", { id, part: "noText" })).works[0]?.title,
      WORKS[2]?.title,
    );
    assert.equal(
      (await call("systematic.flow.works", { id, part: "excluded", criterion: "E1" })).total,
      1,
    );
  }));

test("an included work that was retracted says so where it is listed, and the flow and its picture count it", () =>
  withReview(async ({ call, fixture }, id, [first = ""]) => {
    await call("systematic.decide", { id, stage: "abstract", key: first, outcome: "include" });
    await call("systematic.decide", { id, stage: "full", key: first, outcome: "include" });
    const included = async () =>
      (await call("systematic.works", { id, stage: "full", show: "include" })).rows[0];
    const lines = async () =>
      (await call("systematic.flow.picture", { id, language: "en" })).rows.map((row) => row[1]);
    assert.equal((await included())?.retraction, undefined);
    assert.equal((await call("systematic.flow", { id })).retracted, 0);
    assert.ok(!(await lines()).includes("retracted, or reported as retracted"));

    await recordRetractionCheck(fixture.thesisRoot, {
      answers: [{ sourceId: "S-0001", provider: "crossref", reported: true, on: "2026-05-12" }],
      actor: { id: "app:test" },
      ts: "2026-12-20T10:00:00.000Z",
    });
    assert.equal((await included())?.retraction, "reported");
    assert.equal((await call("systematic.flow", { id })).retracted, 1);
    await call("library.retractions.decide", {
      qualifiedRef: "thesis:S-0001",
      decision: "accepted",
    });
    assert.equal((await included())?.retraction, "retracted");
    assert.equal((await call("systematic.flow", { id })).retracted, 1);
    const { works, total } = await call("systematic.flow.works", { id, part: "retracted" });
    assert.deepEqual([total, works[0]?.key, works[0]?.retraction], [1, first, "retracted"]);
    assert.ok((await lines()).includes("retracted, or reported as retracted"));
  }));

test("values are read from the included works, with the sentence found on its page, and all of it is exported", () =>
  withReview(async ({ call, raw, fixture }, id, [first = ""]) => {
    await call("systematic.decide", { id, stage: "abstract", key: first, outcome: "include" });
    setCell(
      fixture.projectDir,
      id,
      first,
      "F1",
      { state: "proposed", value: "Adaptive refinement", quote: IN_TEXT, page: 1, found: true },
      agent,
      at,
    );
    setCell(
      fixture.projectDir,
      id,
      first,
      "F2",
      { state: "proposed", value: "4000", quote: "four thousand elements", page: 1, found: false },
      agent,
      at,
    );
    // Nothing is shown until the work is included on its full text.
    assert.deepEqual((await call("systematic.values", { id })).rows, []);
    assert.match(
      errorOf(
        await raw("systematic.decide", {
          id,
          stage: "full",
          key: first,
          outcome: "exclude",
          criterion: "E1",
          quote: "about cheese",
        }),
      ).message,
      /not in the text of the work/,
    );
    await call("systematic.decide", { id, stage: "full", key: first, outcome: "include" });
    let [row] = (await call("systematic.values", { id })).rows;
    assert.equal(row?.name, "Lovelace 2021");
    assert.equal(row?.ref, "thesis:S-0001");
    assert.deepEqual(row?.cells.F1, {
      shown: "proposed",
      value: "Adaptive refinement",
      quote: IN_TEXT,
      page: 1,
    });
    assert.equal(row?.cells.F2?.shown, "invalid");
    await call("systematic.value.set", { id, key: first, field: "F1", act: "confirm" });
    assert.match(
      errorOf(
        await raw("systematic.value.set", {
          id,
          key: first,
          field: "F2",
          act: "change",
          value: "many",
          quote: IN_TEXT,
        }),
      ).message,
      /number/i,
    );
    await call("systematic.value.set", {
      id,
      key: first,
      field: "F2",
      act: "change",
      value: "1200",
      quote: "full text number 1",
    });
    [row] = (await call("systematic.values", { id })).rows;
    assert.equal(row?.cells.F1?.shown, "confirmed");
    assert.deepEqual(row?.cells.F2, {
      shown: "changed",
      value: "1200",
      quote: "full text number 1",
      page: 1,
    });
    const flow = await call("systematic.flow", { id });
    assert.deepEqual(
      [flow.found, flow.different, flow.full.include, flow.agent.decisions],
      [3, 3, 1, 0],
    );
    const { files } = await call("systematic.export", { id });
    assert.deepEqual(files, [
      "reviews/wave-solvers/decisions.csv",
      "reviews/wave-solvers/values.csv",
    ]);
    const values = await readFile(join(fixture.projectDir, files[1] ?? ""), "utf8");
    assert.match(values, /^title,authors,year,doi,Method,Method: state/);
    assert.match(
      values,
      /Ada Lovelace; Alan Turing; Grace Hopper,2021,10\.5555\/thesis\.1,Adaptive refinement,confirmed,.*,1200,changed by a person,full text number 1,1\n$/,
    );
    const made = await readFile(join(fixture.projectDir, files[0] ?? ""), "utf8");
    assert.equal(made.trim().split("\n").length, 1 + 3 + 1);

    const picture = await call("systematic.flow.picture", { id, language: "es" });
    assert.equal(picture.title, "Flujo de los trabajos");
    assert.match(picture.svg, />3 encontrados<.*>1 incluido</);
    assert.deepEqual(picture.rows.at(-1), ["incluido", "incluido", "1"]);

    const report = await call("systematic.report", { id, as: "latex", language: "en" });
    assert.deepEqual(report.files, [
      "reviews/wave-solvers/report/report.tex",
      "reviews/wave-solvers/report/flow.png",
      "reviews/wave-solvers/report/refs.bib",
    ]);
    const inProject = (path = "") => join(fixture.projectDir, path);
    const tex = await readFile(inProject(report.files[0]), "utf8");
    assert.match(
      tex,
      /Lovelace et al\. \(2021\)~\\cite\{[^}]+\} & \\raggedright Adaptive refinement.* & \\raggedright 1200 \(p\. 1\)/,
    );
    // What waits is said, with its name.
    assert.match(tex, /Works with no decision yet, by title and abstract \(2\)/);
    assert.match(tex, /Waves in thin plates/);
    assert.equal(report.apart, 2);
    // Another report takes another name.
    const again = await call("systematic.report", { id, as: "latex", language: "en" });
    assert.equal(again.files[0], "reviews/wave-solvers/report-2/report.tex");

    const head = "\\documentclass{article}\n\\usepackage[spanish]{babel}\n";
    await writeFile(inProject("own.tex"), `${head}\\begin{document}\nHola.\n\\end{document}\n`);
    const put = { id, as: "manuscript", language: "en" } as const;
    const { files: written } = await call("systematic.report", { ...put, into: "own.tex" });
    assert.deepEqual(written, [
      "own.tex",
      "review-wave-solvers.tex",
      "review-wave-solvers-flow.png",
    ]);
    assert.equal(
      await readFile(inProject("own.tex"), "utf8"),
      `${head}\\usepackage{graphicx}\n\\usepackage{longtable}\n\\begin{document}\nHola.\n\\input{review-wave-solvers}\n\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\n\\end{document}\n`,
    );
    // The section is in the language of the manuscript.
    assert.match(await readFile(inProject(written[1]), "utf8"), /\\subsection\{Pregunta\}/);
    await writeFile(inProject("part.tex"), "Only a part.\n");
    assert.match(
      errorOf(await raw("systematic.report", { ...put, into: "part.tex" })).message,
      /a part of a manuscript/,
    );
    assert.match(
      errorOf(await raw("systematic.report", { id, as: "word", language: "en" })).message,
      /Pandoc is not on this computer/,
    );
  }));

test("a changed protocol is a new version, and the agent is asked only when there is one and something to read", () =>
  withReview(async ({ call, raw }, id) => {
    await call("systematic.decide", {
      id,
      stage: "abstract",
      key:
        (await call("systematic.works", { id, stage: "abstract", show: "todo" })).rows[0]?.key ??
        "",
      outcome: "include",
    });
    const { version } = await call("systematic.protocol.save", {
      id,
      protocol: {
        ...protocol,
        criteria: [...protocol.criteria, { id: "E2", kind: "exclude", text: "Not in English" }],
      },
    });
    assert.equal(version, 2);
    const review = await call("systematic.get", { id });
    // What was decided before can be looked at again; deciding it again takes it out, with the version there is now.
    assert.deepEqual(review.earlier, { abstract: 1, full: 0 });
    const before = await call("systematic.works", { id, stage: "abstract", show: "earlier" });
    assert.deepEqual([before.total, before.rows[0]?.standing], [1, "include"]);
    const key = before.rows[0]?.key ?? "";
    await call("systematic.decide", { id, stage: "abstract", key, outcome: "include" });
    assert.equal((await call("systematic.get", { id })).earlier.abstract, 0);
    assert.deepEqual(
      review.versions.map(({ version: n, decisions }) => [n, decisions]),
      [
        [2, 0],
        [1, 1],
      ],
    );
    assert.equal(review.protocol.criteria.length, 3);
    assert.equal(
      errorOf(await raw("systematic.read", { id, stage: "abstract" })).code,
      "agent_unavailable",
    );
  }));

test("references of the library that no search found join the review, and the flow and the report say where they are from", () =>
  withReview(async ({ call, raw, fixture }, id, keys) => {
    // The first is a work the search had already found, though the library has it too.
    const refs = ["thesis:S-0001", "thesis:S-0002", "thesis:S-0003"];
    assert.equal(
      errorOf(
        await raw("systematic.add", {
          id,
          refs: ["thesis:S-0002", "thesis:S-9999"],
          from: "other",
        }),
      ).code,
      "not_found",
    );
    assert.equal((await call("systematic.get", { id })).total, keys.length);
    assert.deepEqual(await call("systematic.add", { id, refs, from: "references" }), { added: 2 });
    assert.deepEqual(await call("systematic.add", { id, refs, from: "person" }), { added: 0 });
    const flow = await call("systematic.flow", { id });
    assert.deepEqual(flow.elsewhere, [{ from: "references", count: 2 }]);
    assert.equal(flow.different, keys.length + 2);
    assert.equal(flow.twice, 0);
    const listed = await call("systematic.flow.works", { id, part: "elsewhere" });
    assert.deepEqual(
      listed.works.map(({ ref }) => ref),
      ["thesis:S-0002", "thesis:S-0003"],
    );
    const { rows } = await call("systematic.works", { id, stage: "abstract", show: "todo" });
    assert.equal(rows.length, keys.length + 2);
    const picture = await call("systematic.flow.picture", { id, language: "en" });
    assert.match(picture.svg, /2 added from elsewhere/);
    assert.ok(
      picture.rows.some(
        (row) => row.at(-1) === "2" && /references of other works/.test(row.join(" ")),
      ),
    );
    const { files } = await call("systematic.report", { id, as: "latex", language: "en" });
    const path = files.find((file) => file.endsWith(".tex")) ?? "";
    assert.match(
      readFileSync(join(fixture.projectDir, path), "utf8"),
      /2 works that the search did not find were added: 2 from the references of other works\./,
    );
  }));

test("a work of the library with no abstract is screened by the beginning of its text, and its words are looked for there", () =>
  withReview(async ({ call, raw, fixture }, id) => {
    await call("systematic.add", { id, refs: ["thesis:S-0002"], from: "references" });
    const waiting = async () =>
      (await call("systematic.works", { id, stage: "abstract", show: "todo" })).rows.find(
        ({ ref }) => ref === "thesis:S-0002",
      );
    const key = (await waiting())?.key ?? "";
    const inIts = "Fixture full text number 2 about";
    const asked: string[] = [];
    await readForReview(
      { workspace: fixture.projectDir, review: id, stage: "abstract" },
      {
        model: "claude-haiku-5-5",
        places: [{ id: "thesis", root: fixture.thesisRoot }],
        now: () => at,
        complete: async (_system, user) => {
          asked.push(user);
          return JSON.stringify({
            outcome: "exclude",
            criterion: "E1",
            quote: inIts,
            reason: "It is not about waves.",
          });
        },
      },
    );
    assert.equal(
      asked.filter((user) => /Abstract: not known\. The beginning/.test(user)).length,
      1,
    );
    const read = await waiting();
    assert.deepEqual(
      [read?.agent?.outcome, read?.agent?.quote, read?.agent?.page, read?.agent?.found],
      ["exclude", inIts, 1, true],
    );
    const excluded = { id, stage: "abstract", key, outcome: "exclude", criterion: "E1" } as const;
    assert.match(
      errorOf(await raw("systematic.decide", { ...excluded, quote: "about cheese" })).message,
      /not in the text of the work/,
    );
    await call("systematic.decide", { ...excluded, quote: inIts });
    assert.equal(await waiting(), undefined);
  }));
