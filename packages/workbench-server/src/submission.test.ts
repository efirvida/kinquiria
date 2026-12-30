import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { recordRetractionCheck } from "@kinquiria/library";
import type { AgentOptions } from "./agent-setup.js";
import type { Methods } from "./methods.js";
import { statementOf } from "./submission-statement.js";
import { errorOf, type Harness, withHarness } from "./test-support.js";

type View = Methods["submission.get"]["result"];
type Section = NonNullable<View["check"]>["sections"][number]["id"];

const TEX = `\\documentclass{article}
\\begin{document}
\\begin{abstract}
Across 48 coupons life rose.
\\end{abstract}

\\section{Methods}
We tested 46 coupons.
The slope held, t(28) = 2.20, p = .001 \\cite{adaptive}.
Another \\cite{galerkin,nobody}.

\\section{Results}
These results show that the layup is robust.

\\bibliographystyle{plain}
\\bibliography{own}
\\end{document}
`;
const RULES: Methods["submission.rules.save"]["params"] = {
  name: "Composite Structures",
  source: "Guide for authors",
  takenOn: "2026-12-03",
  abstractWords: 3,
  sections: [{ name: "Methods" }],
  statements: ["Data availability"],
  formats: [],
};
const LIST: Methods["submission.list.save"]["params"] = {
  name: "Test reporting list",
  version: "2.1",
  source: "A group",
  takenOn: "2026-12-03",
  doesNotCover: "Simulations.",
  items: ["How many coupons", "How they were given to each batch", "Consent"],
};
const path = "manuscript/main.tex";
const write = (h: Harness, text = TEX) => {
  writeFileSync(join(h.fixture.projectDir, path), text);
  writeFileSync(
    join(h.fixture.projectDir, "manuscript/own.bib"),
    "@article{adaptive, title={Adaptive mesh refinement for wave propagation}, author={Ada Lovelace}, year={2018}}\n@article{galerkin, title={A discontinuous {Galerkin} scheme for conservation laws}, author={Hopper, Grace}, year={2020}}",
  );
};
const of = (view: View, id: Section) =>
  view.check?.sections.find((section) => section.id === id)?.findings ?? [];
const kinds = (view: View, id: Section) => of(view, id).map(({ kind }) => kind);
const ready = async (h: Harness) => {
  write(h);
  const { id: rules } = await h.call("submission.rules.save", RULES);
  const { id: list } = await h.call("submission.list.save", LIST);
  return { rules, list, view: await h.call("submission.check", { path, rules, list }) };
};

test("a check says what to look at, where, and against which rules; it gives no grade", () =>
  withHarness(async (h) => {
    write(h);
    const first = await h.call("submission.get", { path });
    assert.deepEqual([first.check, first.rules, first.lists], [undefined, [], []]);
    const { view } = await ready(h);
    assert.equal(view.check?.rules?.takenOn, "2026-12-03");
    assert.deepEqual(kinds(view, "rules"), ["words_over", "section_there", "statement_absent"]);
    assert.deepEqual(kinds(view, "list"), Array(3).fill("item_unlooked"));
    assert.ok(of(view, "list").every(({ state }) => state === "unchecked"));
    const size = of(view, "numbers").find(({ kind }) => kind === "sizes_differ");
    assert.deepEqual(
      size?.passages.map(({ quote, line }) => [quote, line]),
      [
        ["Across 48 coupons life rose.", 4],
        ["We tested 46 coupons.", 8],
      ],
    );
    assert.equal(size?.sum, "48 − 46 = 2");
    assert.ok(kinds(view, "claims").includes("claims_none"));
    assert.ok(kinds(view, "claims").includes("sentence_unlinked"));
    assert.deepEqual([of(view, "review"), view.check?.review], [[], undefined]);
    assert.doesNotMatch(JSON.stringify(view.check), /score|"pass"|ready/);
  }));

test("the manuscript that was checked is kept as a version, once for the same text", () =>
  withHarness(async (h) => {
    const { rules, list } = await ready(h);
    const named = async () =>
      (await h.call("history.list", { path })).named.map(({ own }) => own ?? "");
    assert.deepEqual(await named(), ["submission"]);
    await h.call("submission.check", { path, rules, list });
    assert.deepEqual(await named(), ["submission"]);
    const { text, revision } = await h.call("manuscript.read", { path });
    await h.call("manuscript.save", {
      path,
      text: text.replace("46 coupons", "48 coupons"),
      baseRevision: revision,
    });
    await h.call("submission.check", { path, rules, list });
    assert.deepEqual(await named(), ["submission", "submission"]);
  }));

test("the references: a key the library has not, what the own bibliography says, and retractions with their date", () =>
  withHarness(async (h) => {
    const before = (await ready(h)).view;
    assert.deepEqual(kinds(before, "references"), [
      "key_unknown",
      "retractions_unasked",
      "bib_differs",
      "bib_agrees",
      "copies_none",
    ]);
    const differs = of(before, "references").find(({ kind }) => kind === "bib_differs");
    assert.deepEqual(differs?.values, {
      key: "adaptive",
      field: "year",
      text: "2018",
      library: "2019",
    });
    const kept = await recordRetractionCheck(h.fixture.thesisRoot, {
      answers: [
        { sourceId: "S-0001", provider: "crossref", reported: true, on: "2024-05-12" },
        {
          sourceId: "S-0002",
          provider: "crossref",
          reported: false,
          notices: [{ kind: "correction", doi: "10.5555/e.1" }],
        },
      ],
      actor: { id: "app:retraction-check" },
      ts: "2026-12-24T09:00:00.000Z",
    });
    assert.deepEqual(kept.problems, []);
    const after = await h.call("submission.check", { path });
    const [retracted] = of(after, "references").filter(({ kind }) => kind === "retracted");
    assert.equal(retracted?.values.by, "crossref");
    assert.equal(retracted?.values.asked, "2026-12-24T09:00:00.000Z");
    const noticed = of(after, "references").find(({ kind }) => kind === "noticed");
    assert.equal(noticed?.values.kind, "correction");
    assert.equal(noticed?.values.doi, "10.5555/e.1");
    const none = of(after, "references").find(({ kind }) => kind === "retractions_none");
    assert.deepEqual(none?.values, { n: "1", since: "2026-12-24T09:00:00.000Z" });
    assert.ok(!kinds(after, "references").includes("retractions_unasked"));
    await recordRetractionCheck(h.fixture.thesisRoot, {
      answers: [],
      unknown: ["S-0002"],
      actor: { id: "app:retraction-check" },
      ts: "2026-12-24T10:00:00.000Z",
    });
    const unknown = await h.call("submission.check", { path });
    assert.ok(kinds(unknown, "references").includes("source_not_found"));
    // The checks made are kept, and each says what it said.
    assert.equal(unknown.checks.length, 3);
    const old = await h.call("submission.get", {
      path,
      check: unknown.checks.at(-1)?.id as string,
    });
    assert.ok(kinds(old, "references").includes("retractions_unasked"));
  }));

test("the person answers the checklist; a passage that is not in the text any more says so", () =>
  withHarness(async (h) => {
    const { list } = await ready(h);
    const on = (params: object) =>
      h.call("submission.item", { path, list, item: 1, state: "present", ...params });
    const present = await on({ quote: "We tested 46 coupons." });
    assert.deepEqual(
      of(present, "list")[0]?.passages.map(({ line }) => line),
      [8],
    );
    assert.equal(of(present, "list")[0]?.state, "there");
    assert.match(
      errorOf(await h.raw("submission.item", { path, list, item: 2, state: "na" })).message,
      /why/,
    );
    assert.match(
      errorOf(
        await h.raw("submission.item", {
          path,
          list,
          item: 2,
          state: "present",
          quote: "Not here",
        }),
      ).message,
      /not in the manuscript/,
    );
    const na = await on({ item: 3, state: "na", reason: "No participants." });
    assert.deepEqual(of(na, "list")[2]?.state, "na");
    write(h, TEX.replace("We tested 46 coupons.", "Many were broken."));
    const lost = await h.call("submission.get", { path });
    assert.equal(lost.check?.changed, true);
    const again = await h.call("submission.check", { path });
    assert.deepEqual(kinds(again, "list"), ["item_lost", "item_unlooked", "item_na"]);
    assert.equal(again.check?.changed, false);
  }));

test("what is set aside stays set aside in the next check, with its reason, and comes back", () =>
  withHarness(async (h) => {
    const { view } = await ready(h);
    const finding = of(view, "rules")[0]?.id as string;
    await h.call("submission.aside", { path, finding, reason: "The editor agreed." });
    const next = await h.call("submission.check", { path });
    assert.equal(of(next, "rules")[0]?.aside?.reason, "The editor agreed.");
    const back = await h.call("submission.aside", { path, finding });
    assert.equal(of(back, "rules")[0]?.aside, undefined);
  }));

const answering = (text: string, asked: string[] = []): AgentOptions => ({
  createDriver: () => {
    throw new Error("no conversation");
  },
  openModels: async () => ({
    reaches: () => true,
    close: async () => {},
    ask: async ({ user }) => {
      asked.push(user);
      return { text, tokens: 1 };
    },
  }),
});

test("a model suggests passages; its words are looked for in the text, and the person confirms them", () => {
  const asked: string[] = [];
  const text = `Here it is: ${JSON.stringify({
    items: [
      { item: 1, quote: "We tested 46 coupons.", why: "It does not say why 46." },
      { item: 2, quote: "Words the model made up.", why: "" },
    ],
  })}`;
  return withHarness(
    async (h) => {
      const { list } = await ready(h);
      await h.call("routing.set", {
        scope: "project",
        kind: "conversation",
        model: { provider: "p", id: "stand-in", family: "f" },
      });
      const view = await h.call("submission.look", { path });
      assert.equal(asked.length, 1);
      // Made-up words are not a passage and not a "missing" either; nothing found is.
      assert.deepEqual(kinds(view, "list"), ["item_suggested", "item_unlooked", "item_missing"]);
      const [first] = of(view, "list");
      assert.deepEqual([first?.state, first?.values.reason], ["look", "It does not say why 46."]);
      const confirmed = await h.call("submission.item", { path, list, item: 1, state: "present" });
      assert.deepEqual(kinds(confirmed, "list")[0], "item_present");
      assert.equal(of(confirmed, "list")[0]?.values.found, "model");
    },
    { agent: answering(text, asked) },
  );
});

test("the statement is made from the records, and says who answers for the text only when they said so", () =>
  withHarness(async (h) => {
    write(h);
    assert.equal((await h.call("submission.get", { path })).statement.text, "");
    const put = await h.raw("submission.statement.put", { path });
    assert.match(errorOf(put).message, /no statement/);
    const said = await h.call("submission.statement", {
      path,
      confirmed: true,
      text: "We used a model for 10% of the text.",
    });
    assert.match(
      said.statement.text,
      /^We used .* reviewed the text and takes responsibility for it\.$/,
    );
    assert.equal(said.statement.edited, true);
    const { proposalId } = await h.call("submission.statement.put", { path });
    const { proposals } = await h.call("manuscript.proposals", { path });
    const mine = proposals.find(({ id }) => id === proposalId);
    assert.equal(mine?.by.byYou, true);
    await h.call("manuscript.decide", { proposalId, decision: "accept", confirmed: true });
    const tex = readFileSync(join(h.fixture.projectDir, path), "utf8");
    assert.match(
      tex,
      /\\section\*\{Statement on the use of AI\}\nWe used a model for 10\\% of the text\. .*\n\n\\bibliographystyle\{plain\}/,
    );
    const taken = await h.call("submission.statement", {
      path,
      confirmed: false,
      text: said.statement.text,
    });
    assert.equal(taken.statement.text, "We used a model for 10% of the text.");
    assert.equal(taken.statement.confirmed, undefined);
  }));

test("the statement in the language of the manuscript, with the work, the sections and the languages", () => {
  const use = {
    models: ["anthropic/claude-x"],
    tasks: new Set(["searching", "analysis"] as const),
    sections: ["abstract", "Methods"],
    unplaced: 0,
    languages: ["English"],
  };
  assert.equal(
    statementOf(use, "en-US"),
    "The authors used Kinquiria with the model claude-x (anthropic) to search the literature, to write part of the analysis code, to suggest wording in the abstract and the section “Methods” and to put text of the authors into English. The authors decided on each suggestion, and the accepted ones are recorded.",
  );
  assert.match(statementOf(use, "es"), /^Se usó Kinquiria con el modelo claude-x/);
  const none = { ...use, tasks: new Set<never>(), sections: [], languages: [] };
  assert.equal(statementOf(none, "en-US"), "");
});

test("a manuscript that gets another name keeps its check", () =>
  withHarness(async (h) => {
    const { list } = await ready(h);
    await h.call("submission.item", {
      path,
      list,
      item: 1,
      state: "present",
      quote: "We tested 46 coupons.",
    });
    await h.call("files.rename", { from: path, to: "manuscript/paper.tex" });
    assert.ok(!existsSync(join(h.fixture.projectDir, path)));
    const view = await h.call("submission.get", { path: "manuscript/paper.tex" });
    assert.equal(view.check?.changed, false);
    assert.equal(of(view, "list")[0]?.passages[0]?.path, "manuscript/paper.tex");
  }));

test("words that are also in a source are shown with it, once", () =>
  withHarness(async (h) => {
    const copied = "Fixture full text number 1 about wave propagation and";
    const check = () => h.call("submission.check", { path });
    const about = (view: View) =>
      of(view, "references").filter(({ kind }) => kind.startsWith("copies_"));
    write(h);
    assert.deepEqual(
      about(await check()).map(({ kind, state }) => [kind, state]),
      [["copies_none", "there"]],
    );
    const line = (words: string) => TEX.replace("We tested 46 coupons.", words);
    write(h, line(`We tested. ${copied}.\nAgain, ${copied}.`));
    const [first, ...rest] = about(await check());
    assert.deepEqual(rest, []);
    assert.deepEqual(
      [first?.kind, first?.state, first?.values.n, first?.passages],
      ["copies_found", "look", "9", [{ quote: copied, path, line: 8 }]],
    );
    assert.ok(first?.values.title);
    // Set aside, it stays so when the text moves.
    await h.call("submission.aside", { path, finding: first?.id ?? "", reason: "the usual name" });
    write(h, line(`One line more.\n${copied}.`));
    assert.ok(about(await check())[0]?.aside);
    // Between quotation marks they are the source's, and said to be.
    write(h, line(`They say \`\`${copied}''.`));
    assert.deepEqual(
      about(await check()).map(({ kind }) => kind),
      ["copies_none"],
    );
  }));

test("without the full text of any reference, that no words were compared is said", () =>
  withHarness(async (h) => {
    for (const root of [h.fixture.thesisRoot, h.fixture.labRoot])
      rmSync(root, { recursive: true, force: true });
    write(h);
    const view = await h.call("submission.check", { path });
    const [last] = of(view, "references").slice(-1);
    assert.deepEqual(
      [last?.kind, last?.state, last?.values],
      ["copies_unread", "unchecked", { sources: "0" }],
    );
  }));

test("a claim in the abstract or the conclusions that no panel reviewed is said, and one of the middle is not", () =>
  withHarness(async (h) => {
    const claim = async (text: string) => (await h.call("ledger.claim.save", { text })).id;
    const first = await claim("Life rose.");
    const second = await claim("The slope held.");
    const third = await claim("Life is long.");
    write(
      h,
      TEX.replace("coupons life rose.", `coupons life rose by \\kqvalue{${first}/value}.`)
        .replace("The slope held", `The slope held at \\kqvalue{${second}/value}`)
        .replace(
          "\\bibliographystyle",
          `\\section{\\textbf{Summary and conclusions}}\nLife is \\kqvalue{${third}/value}, and \\kqvalue{${first}/value} again.\n\n\\bibliographystyle`,
        ),
    );
    const view = await h.call("submission.check", { path });
    const said = of(view, "claims").filter(({ kind }) => kind === "claim_unreviewed");
    assert.deepEqual(
      said.map(({ state, values }) => [state, values.id, values.where]),
      [
        ["unchecked", first, "abstract"],
        ["unchecked", third, "conclusions"],
      ],
    );
  }));
