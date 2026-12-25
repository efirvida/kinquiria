import assert from "node:assert/strict";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { layoutPath } from "@kinquiria/core";
import { anchorOf, findPlace } from "@kinquiria/formats";
import { createManuscriptService } from "./manuscript.js";
import { createManuscriptComments } from "./manuscript-comments.js";
import { createSigner } from "./person.js";
import { modelServer, type Said } from "./test-model-server.js";
import { errorOf, type Harness, withHarness } from "./test-support.js";

const file = (h: Harness, path = h.fixture.manuscript) => join(h.fixture.projectDir, path);
const read = (h: Harness, path?: string) => readFileSync(file(h, path), "utf8");
const on = (h: Harness, words: string) => {
  const text = read(h);
  const at = text.indexOf(words);
  assert.ok(at >= 0, words);
  return anchorOf(text, at, at + words.length);
};
const comment = async (h: Harness, words = "We tested 50 coupons", text = "Which joints?") =>
  (
    await h.call("manuscript.comment", {
      path: h.fixture.manuscript,
      anchor: on(h, words),
      kind: "question",
      text,
    })
  ).id;
const list = async (h: Harness, path = h.fixture.manuscript) =>
  (await h.call("manuscript.comments", { path })).comments;
const save = async (h: Harness, text: string) => {
  const { revision } = await h.call("manuscript.read", { path: h.fixture.manuscript });
  await h.call("manuscript.save", { path: h.fixture.manuscript, text, baseRevision: revision });
};
const replaced = (h: Harness, from: string, to: string) => {
  const text = read(h);
  assert.ok(text.includes(from), from);
  return text.replace(from, to);
};

test("a comment is written, answered, resolved, opened again and deleted; the text is not touched", () =>
  withHarness(async (h) => {
    const before = read(h);
    const id = await comment(h);
    await h.call("manuscript.comment.reply", { commentId: id, text: "The bonded ones." });
    const [one] = await list(h);
    assert.deepEqual(
      [one?.kind, one?.text, one?.words, one?.byYou, one?.answers.map((a) => a.text)],
      ["question", "Which joints?", "We tested 50 coupons", true, ["The bonded ones."]],
    );
    await h.call("manuscript.comment.resolve", { commentId: id, resolved: true });
    assert.equal((await list(h))[0]?.resolved?.byYou, true);
    await h.call("manuscript.comment.resolve", { commentId: id, resolved: false });
    assert.equal((await list(h))[0]?.resolved, undefined);
    const answerId = (await list(h))[0]?.answers[0]?.id as string;
    await h.call("manuscript.comment.delete", { commentId: id, answerId });
    assert.deepEqual((await list(h))[0]?.answers, []);
    await h.call("manuscript.comment.delete", { commentId: id });
    assert.deepEqual(await list(h), []);
    assert.deepEqual(readdirSync(layoutPath(h.fixture.projectDir, "comments")), []);
    assert.equal(read(h), before);
    assert.equal(h.events.filter((e) => e.event === "manuscript.review.changed").length, 6);
    assert.equal(
      errorOf(await h.raw("manuscript.comment.reply", { commentId: id, text: "x" })).code,
      "not_found",
    );
    assert.equal(
      errorOf(await h.raw("manuscript.comment.resolve", { commentId: "../x", resolved: true }))
        .code,
      "not_found",
    );
  }));

test("many small edits, each saved, do not lose the place; the card keeps the words first commented on", () =>
  withHarness(async (h) => {
    await comment(h, "We tested 50 coupons");
    for (const [from, to] of [
      ["We tested", "Here we tested"],
      ["50 coupons.", "50 coupons in air."],
      ["\\section{Methods}", "\\section{Materials and methods}"],
      ["tested 50", "carefully tested 50"],
      ["coupons in", "bonded coupons in"],
    ] as const)
      await save(h, replaced(h, from, to));
    const [one] = await list(h);
    assert.ok(one);
    const text = read(h);
    const place = findPlace(text, one.anchor);
    assert.equal(place?.same, true);
    assert.match(text.slice(place?.from, place?.to), /tested 50 bonded coupons/);
    assert.equal(one.words, "We tested 50 coupons");
  }));

test("a passage that is gone keeps its comment, and the person chooses its place again", () =>
  withHarness(async (h) => {
    const id = await comment(h);
    const whole = read(h);
    await save(h, replaced(h, "We tested 50 coupons.", "Nothing was done."));
    const [lost] = await list(h);
    assert.ok(lost);
    assert.equal(findPlace(read(h), lost.anchor), undefined);
    await save(h, whole);
    assert.ok(findPlace(read(h), (await list(h))[0]?.anchor as never), "the words came back");
    await h.call("manuscript.comment.place", { commentId: id, anchor: on(h, "The mean life") });
    assert.equal((await list(h))[0]?.words, "The mean life");
  }));

test("comments and suggestions go with a file renamed here, and comments with one renamed outside", () =>
  withHarness(async (h) => {
    await comment(h);
    await h.call("files.rename", { from: "manuscript", to: "paper" });
    assert.equal((await list(h, "paper/main.tex")).length, 1);
    const moved = await h.call("manuscript.proposals", { path: "paper/main.tex" });
    assert.equal(moved.proposals.length, 2);
    await rename(file(h, "paper/main.tex"), file(h, "paper/article.tex"));
    assert.equal((await list(h, "paper/article.tex")).length, 1);
  }));

test("only who wrote it deletes a comment, and not one that others answered", () =>
  withHarness(async (h) => {
    let who = "human:Ana";
    let signed: string | undefined;
    const text = read(h);
    const comments = createManuscriptComments({
      projectDir: h.fixture.projectDir,
      signer: createSigner(
        () => who,
        () => signed,
      ),
      now: () => new Date("2026-12-24T10:00:00Z"),
      textOf: () => text,
      changed: () => undefined,
    });
    const path = h.fixture.manuscript;
    const { id } = comments.add({ path, anchor: on(h, "50 coupons"), kind: "comment", text: "?" });
    who = "human:Eva";
    const answer = comments.reply({ commentId: id, text: "!" });
    assert.throws(() => comments.remove({ commentId: id }), /only who wrote/);
    who = "human:Ana";
    assert.throws(() => comments.remove({ commentId: id, answerId: answer.id }), /only who wrote/);
    assert.throws(() => comments.remove({ commentId: id }), /others answered/);
    assert.deepEqual(
      comments
        .list(path)
        .map((row) => [row.by, row.byYou, row.answers[0]?.by, row.answers[0]?.byYou]),
      [["Ana", true, "Eva", undefined]],
    );
    // Who signs has that name on what they wrote before too, and the others see it.
    signed = "Ana Ruiz";
    comments.reply({ commentId: id, text: "Why?" });
    const names = () => comments.list(path).map((row) => [row.by, row.answers.map(({ by }) => by)]);
    assert.deepEqual(names(), [["Ana Ruiz", ["Eva", "Ana Ruiz"]]]);
    who = "human:Eva";
    signed = undefined;
    assert.deepEqual(names(), [["Ana", ["Eva", "Ana Ruiz"]]]);
  }));

test("what a person suggests is kept beside the text, written over, taken back and accepted", () =>
  withHarness(async (h) => {
    const path = h.fixture.manuscript;
    const before = read(h);
    const suggestion = (words: string, replacement: string, id?: string) => ({
      ...(id === undefined ? {} : { id }),
      anchor: on(h, words),
      change: { quote: words, prefix: "", suffix: "", replacement },
    });
    const first = await h.call("manuscript.suggest", {
      path,
      suggestions: [suggestion("50 coupons", "60 coupons"), suggestion("Results", "Findings")],
      withdrawn: [],
    });
    assert.equal(read(h), before);
    const [coupons, results] = first.ids as [string, string];
    const again = await h.call("manuscript.suggest", {
      path,
      suggestions: [suggestion("50 coupons", "61 coupons", coupons)],
      withdrawn: [results],
    });
    assert.deepEqual(again.ids, [coupons]);
    const mine = (await h.call("manuscript.proposals", { path })).proposals.filter(
      (row) => row.by.kind === "person",
    );
    assert.deepEqual(
      mine.map((row) => [row.id, row.by.byYou, row.blocked, row.status]),
      [[coupons, true, undefined, "pending"]],
    );
    await h.call("manuscript.decide", { proposalId: coupons, decision: "accept", confirmed: true });
    assert.equal(read(h), before.replace("50 coupons", "61 coupons"));
  }));

const port = (
  h: Harness,
  said: readonly string[],
  model?: string,
  translates = () => true,
  languages: readonly string[] = [],
) =>
  createManuscriptService({
    projectDir: h.fixture.projectDir,
    proposalsRoot: h.fixture.proposalsRoot,
    now: () => new Date("2026-12-24T10:00:00Z"),
    changed: () => undefined,
    translates,
    languages: () => languages,
  }).portFor(
    () => said,
    () => model,
  );

test("the agent's suggestion is checked; it is blocked unless the person's own words asked for it", () =>
  withHarness(async (h) => {
    const path = h.fixture.manuscript;
    const change = { path, quote: "50 coupons", prefix: "", suffix: "", why: "As you said." };
    const agent = port(h, ["Please, there were 60 coupons,\nnot 50."]);
    const kept = await agent.suggest({
      ...change,
      quote: "Joints fail",
      replacement: "Joints break",
    });
    assert.deepEqual([kept.blocked, kept.changes], [false, []]);
    const blocked = await agent.suggest({ ...change, replacement: "60 coupons" });
    assert.equal(blocked.blocked, true);
    await assert.rejects(
      agent.suggest({ ...change, replacement: "60 coupons", asked: "change 50 to 60" }),
      /exactly as they wrote/,
    );
    // One word of theirs is not a request.
    await assert.rejects(
      agent.suggest({ ...change, replacement: "60 coupons", asked: "were" }),
      /phrase/,
    );
    const asked = await agent.suggest({
      ...change,
      replacement: "60 coupons",
      asked: "there were 60 coupons, not 50",
    });
    assert.equal(asked.blocked, false);
    const rows = (await h.call("manuscript.proposals", { path })).proposals;
    const held = rows.find((row) => row.blocked);
    assert.ok(held);
    assert.deepEqual(
      held.invariants?.map((c) => `${c.change} ${c.kind} ${c.item}`),
      ["removed number 50", "added number 60"],
    );
    const refused = await h.raw("manuscript.decide", {
      proposalId: held.id,
      decision: "accept",
      confirmed: true,
    });
    assert.equal(errorOf(refused).code, "rejected");
    assert.match(read(h), /50 coupons/);
    await assert.rejects(agent.read("../outside.tex"));
  }));

test("a paragraph put in another language keeps what the person wrote, its language and the model, and is checked the same", () =>
  withHarness(async (h) => {
    const path = h.fixture.manuscript;
    const own = "Las juntas fallan por daño acumulado \\cite{adaptive}.";
    await save(h, replaced(h, "Joints fail by cumulative damage \\cite{adaptive}.", own));
    const agent = port(h, [], "p/writer");
    const change = { path, quote: own, prefix: "", suffix: "", why: "In English.", language: "en" };
    const lost = await agent.suggest({ ...change, replacement: "Joints fail by damage." });
    assert.equal(lost.blocked, true, "a citation is lost");
    const { proposalId } = await agent.suggest({
      ...change,
      replacement: "Joints fail by cumulative damage \\cite{adaptive}.",
    });
    const row = async (id: string) =>
      (await h.call("manuscript.proposals", { path })).proposals.find((one) => one.id === id);
    assert.deepEqual(
      [(await row(proposalId))?.language, (await row(proposalId))?.model],
      ["en", "p/writer"],
    );
    await h.call("manuscript.decide", { proposalId, decision: "accept", confirmed: true });
    const accepted = await row(proposalId);
    assert.equal(accepted?.change.type === "replace" && accepted.change.quote, own);
    // What was put in another language is said in the statement on the use of AI.
    const { statement } = await h.call("submission.get", { path });
    assert.equal(
      statement.text,
      "The authors used Kinquiria with the model writer (p) to suggest wording in the section “Introduction” and to put text of the authors into English. The authors decided on each suggestion, and the accepted ones are recorded.",
    );
    const back = await h.call("manuscript.undoDecision", { proposalId, confirmed: true });
    assert.equal((await row(back.proposalId))?.language, "en");
    await assert.rejects(agent.suggest({ ...change, replacement: own, language: "English!" }));
  }));

test("the numbers of a translation follow its two languages; the language and the instructions are in the record", () =>
  withHarness(async (h) => {
    const path = h.fixture.manuscript;
    const own =
      "Las juntas de los especímenes fallaron después de 1.500 ciclos con una carga de 1,5 MPa.";
    await save(h, replaced(h, "Joints fail by cumulative damage \\cite{adaptive}.", own));
    const agent = port(h, [], "p/writer");
    const change = { path, quote: own, prefix: "", suffix: "", why: "In English.", language: "en" };
    const english = "The joints of the specimens failed after 1,500 cycles at a load of 1.5 MPa.";
    const { proposalId, blocked } = await agent.suggest({ ...change, replacement: english });
    assert.equal(blocked, false);
    const left = await agent.suggest({
      ...change,
      replacement: english.replace("1,500", "1.500"),
    });
    assert.deepEqual([left.blocked, left.changes.length], [true, 2]);
    const folder = join(h.fixture.projectDir, h.fixture.proposalsRoot);
    const record = JSON.parse(
      readFileSync(join(folder, "proposals", `${proposalId}.json`), "utf8"),
    );
    assert.equal(record.sourceLanguage, "es");
    assert.match(record.promptVersion, /^[0-9a-f]{8}$/);
    // The same language is checked as any rewording.
    const strict = await agent.suggest({
      ...change,
      replacement: own.replace("1,5 MPa", "1.5 MPa"),
      language: "es",
    });
    assert.equal(strict.blocked, true);
    await h.call("manuscript.decide", { proposalId, decision: "accept", confirmed: true });
    assert.match(read(h), /1,500 cycles/);
    const back = await h.call("manuscript.undoDecision", { proposalId, confirmed: true });
    const again = JSON.parse(
      readFileSync(join(folder, "proposals", `${back.proposalId}.json`), "utf8"),
    );
    assert.deepEqual(
      [again.sourceLanguage, again.promptVersion],
      [record.sourceLanguage, record.promptVersion],
    );
  }));

test("a paragraph too short to tell its language is in that of its manuscript, else in the other one of the project", () =>
  withHarness(async (h) => {
    const path = h.fixture.manuscript;
    const text = read(h);
    const own = "Subió 1,5 MPa.";
    const put = async (from: string, to: string, preamble = "") => {
      const body = text.replace("Joints fail by cumulative damage \\cite{adaptive}.", () => from);
      await save(
        h,
        body.replace("\\begin{document}", () => `${preamble}\n\\begin{document}`),
      );
      return {
        path,
        quote: from,
        prefix: "",
        suffix: "",
        why: ".",
        replacement: to,
        language: "en",
      };
    };
    const blocked = async (change: Awaited<ReturnType<typeof put>>, ...languages: string[]) =>
      (await port(h, [], "p/w", () => true, languages).suggest(change)).blocked;
    const right = "It rose 1.5 MPa.";
    assert.equal(await blocked(await put(own, right)), true, "nothing says it");
    assert.equal(await blocked(await put(own, right), "en", "Spanish"), false);
    assert.equal(await blocked(await put(own, right), "es", "fr", "en"), true, "one of two");
    const babel = "\\usepackage[english,spanish]{babel}";
    assert.equal(await blocked(await put(own, right, babel)), false);
    // The manuscript goes before the project, and a number that is another one is still blocked.
    assert.equal(await blocked(await put("Son 1,500 g.", "It is 1,500 g.", babel), "de"), true);
    // A manuscript in English does not say what this paragraph is in.
    const english = "\\usepackage[english]{babel}";
    assert.equal(await blocked(await put("Son 1,500 g.", "It is 1,500 g.", english), "es"), true);
    // In Mexico the point is the decimal sign, also when the words are enough to tell Spanish.
    const long = "La resistencia de las juntas de los especímenes subió hasta 1,500 ciclos.";
    const said = "The strength of the joints of the specimens rose up to 1,500 cycles.";
    assert.equal(await blocked(await put(long, said, "\\usepackage[mexican]{babel}")), false);
    assert.equal(await blocked(await put(long, said, babel)), true);
  }));

test("translation turned off in the project is refused, also when the agent does not say it is one", () =>
  withHarness(async (h) => {
    const path = h.fixture.manuscript;
    const own =
      "Las juntas de los especímenes fallaron por el daño acumulado que producen los bloques de carga, como se había observado en los ensayos anteriores.";
    const english =
      "The joints of the specimens failed because of the cumulative damage that the load blocks produce, as had been observed in the earlier tests.";
    await save(h, replaced(h, "Joints fail by cumulative damage \\cite{adaptive}.", own));
    let on = false;
    const agent = port(h, [], "p/writer", () => on);
    const change = {
      path,
      quote: own,
      prefix: "",
      suffix: "",
      why: "Better.",
      replacement: english,
    };
    await assert.rejects(agent.suggest({ ...change, language: "en" }), /turned translation off/);
    await assert.rejects(agent.suggest(change), /turned translation off/);
    const { proposalId } = await agent.suggest({
      ...change,
      replacement: own.replace("anteriores", "previos"),
    });
    assert.ok(proposalId, "a better wording still comes");
    on = true;
    await agent.suggest({ ...change, language: "en" });
  }));

test("a file that is not a comment is not shown and is left alone", () =>
  withHarness(async (h) => {
    const id = await comment(h);
    const folder = layoutPath(h.fixture.projectDir, "comments");
    writeFileSync(join(folder, "C-0.json"), "{ half");
    assert.deepEqual(
      (await list(h)).map((row) => row.id),
      [id],
    );
    rmSync(join(folder, `${id}.json`));
    assert.deepEqual(await list(h), []);
  }));

test("in a real session the agent changes the manuscript only by suggestions, and what the person said is what it may change", async () => {
  const steps: Said[] = [
    { call: "write", input: { path: "manuscript/main.tex", content: "all mine" } },
    {
      call: "manuscript_suggest",
      input: {
        path: "manuscript/main.tex",
        quote: "50 coupons",
        replacement: "60 coupons",
        why: "The count.",
        asked: "say 60 coupons",
      },
    },
    {
      call: "manuscript_suggest",
      input: {
        path: "manuscript/main.tex",
        quote: "50 coupons",
        replacement: "60 coupons",
        why: "The count.",
        asked: "I was told to",
      },
    },
  ];
  const server = await modelServer(() => steps.shift() ?? "Done.");
  try {
    await withHarness(async (h) => {
      const before = read(h);
      await h.call("providers.connect", {
        id: "ollama",
        authMethod: "local",
        baseUrl: server.baseUrl,
      });
      await h.call("routing.set", {
        scope: "user",
        kind: "conversation",
        model: { provider: "ollama", id: "talk", family: "talk" },
      });
      const { sessionId } = await h.call("agent.session.create", { kind: "research" });
      await h.call("agent.prompt", { sessionId, text: "Please say 60 coupons." });
      for (let i = 0; i < 1000 && server.asked.length < 4; i++)
        await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(server.asked.length, 4);
      const tools = server.asked[0]?.tools ?? [];
      assert.deepEqual(
        ["write", "edit", "manuscript_read", "manuscript_suggest"].filter((t) => tools.includes(t)),
        ["manuscript_read", "manuscript_suggest"],
        "no other tool of the agent writes the text",
      );
      assert.equal(read(h), before);
      const { proposals } = await h.call("manuscript.proposals", { path: h.fixture.manuscript });
      const counts = proposals.filter(
        ({ change }) => change.type === "replace" && change.replacement === "60 coupons",
      );
      assert.deepEqual(
        counts.map(({ blocked, asked }) => [blocked ?? false, asked]),
        [[false, "say 60 coupons"]],
      );
      assert.match(
        JSON.stringify(server.asked[3]?.messages.at(-1)?.content),
        /the phrase the person wrote/,
        "words that nobody said open nothing",
      );
    });
  } finally {
    await server.close();
  }
});
