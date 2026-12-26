import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { layoutRelative } from "@kinquiria/core";
import { type IndexedSourceText, readVoiceText, voicePath } from "@kinquiria/harness";
import { MethodError, sayIt } from "./errors.js";
import { createManuscriptService } from "./manuscript.js";
import { createVoice, draftLines, LEAST_FIELD_TEXTS } from "./voice.js";
import { proseOfLatex, proseOfMarkdown, proseOfSource, wholeOfSource } from "./voice-prose.js";

const NOW = new Date("2026-12-25T10:00:00.000Z");

/** A source as an index holds it: a heading, and its paragraphs one after another. */
const sourceOf = (
  sourceId: string,
  sections: readonly (readonly [string, string])[],
  language = "en",
) => {
  const parts: IndexedSourceText["parts"][number][] = [];
  let at = 0;
  for (const [section, text] of sections) {
    const stored = `${section}\n\n${text}`;
    parts.push({ start: at, finish: at + stored.length, section, kind: "paragraph", text: stored });
    at += stored.length + 2;
  }
  return { sourceId, language, parts };
};
const METHODS =
  "The coupons were taken from one plate. They were loaded at a fixed ratio. The cracks were measured every thousand cycles. All tests were stopped at failure.";
const RESULTS =
  "The crack grows by a fixed amount in every block of the spectrum. We find that the rate is constant. Smith et al. (2020) saw the same in steel.";
const field = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    sourceOf(`S-000${index + 1}`, [
      [
        "1. Introduction",
        "Fatigue of bonded joints is not well known. It was studied by few (Lee, 2019).",
      ],
      ["2. Methods", METHODS],
      ["2.1 Specimens", "The specimens were made of aluminium. They were cleaned with acetone."],
      ["3. Results", RESULTS],
      ["References", "Lee, A. 2019. A paper that nobody counts as prose of the work at all."],
    ]),
  );

const project = (sources: readonly IndexedSourceText[] = []) => {
  const root = mkdtempSync(join(tmpdir(), "voice-server-"));
  let time = 0;
  const voice = createVoice({
    projectDir: root,
    now: () => NOW,
    libraries: () => [{ id: "main", root: join(root, "library") }],
    fullTexts: async () => [...sources],
    titles: () => new Map(sources.map(({ sourceId }) => [sourceId, `Title of ${sourceId}`])),
    clock: () => time++,
  });
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  return { root, voice, put, done: () => rmSync(root, { recursive: true, force: true }) };
};
const refused = async (run: Promise<unknown>, code: string, message: RegExp) =>
  assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof MethodError);
    assert.equal(error.code, code);
    assert.match(error.message, message);
    // A sentence of the application: written once, with its values beside it.
    assert.ok(error.said !== undefined && sayIt(error.said) === error.message);
    return true;
  });

test("the prose of a source is its paragraphs by kind of section, without headings or references", () => {
  const [source] = field(1);
  const prose = proseOfSource(source?.parts ?? []);
  assert.equal(prose.results, RESULTS);
  // A numbered heading under the methods is methods; the references are nobody's prose.
  assert.equal(
    prose.methods,
    `${METHODS}\n\nThe specimens were made of aluminium. They were cleaned with acetone.`,
  );
  assert.ok(prose.whole?.startsWith("Fatigue of bonded joints"));
  assert.ok(!prose.whole?.includes("Lee, A. 2019"));
  assert.ok(!prose.whole?.includes("Introduction"));
  assert.equal(prose.discussion, undefined);
  // A paragraph the index cut in two is one; a table between two paragraphs is not prose.
  const cut = proseOfSource([
    { start: 0, finish: 10, section: "Results", kind: "paragraph", text: "Results\n\nOne half" },
    { start: 11, finish: 20, section: "Results", kind: "paragraph", text: "and the other." },
    { start: 22, finish: 30, section: "Results", kind: "table", text: "a|b" },
    { start: 32, finish: 40, section: "Results", kind: "paragraph", text: "A new one." },
  ]);
  assert.equal(cut.results, "One half and the other.\n\nA new one.");
});

test("the prose of a LaTeX file leaves out its commands, floats, headings, comments and references", () => {
  const prose = proseOfLatex(
    [
      "\\documentclass{article}\\title{A title}\\author{A. Person}",
      "\\begin{document}\\maketitle",
      "\\section{Introduction}",
      "Fatigue is \\emph{not} well known~\\cite{lee2019}. % a comment that is not read",
      "\\subsection{Aim}",
      "We measure it.",
      "\\section{Materials and methods}",
      "The coupons were cut.",
      "\\begin{figure}\\caption{A caption that is not prose.}\\end{figure}",
      "\\section{Acknowledgements}",
      "We thank nobody.",
      "\\end{document}",
    ].join("\n"),
  );
  const flat = (text: string | undefined) => text?.replace(/\s+/g, " ").trim();
  assert.equal(flat(prose.introduction), "Fatigue is not well known . We measure it.");
  assert.equal(flat(prose.methods), "The coupons were cut.");
  assert.equal(
    flat(prose.whole),
    "Fatigue is not well known . We measure it. The coupons were cut.",
  );
});

test("the prose of a Markdown file follows its headings", () => {
  const prose = proseOfMarkdown(
    "# Methods\n\nThe *coupons* were cut, see [the plan](plan.md).\n\n## Samples\n\n- Ten of them.\n\n```\ncode\n```\n\n| a | b |\n\n# References\n\nLee 2019.\n",
  );
  assert.equal(prose.methods, "The coupons were cut, see the plan.\n\nTen of them.");
  assert.equal(prose.whole, prose.methods);
});

test("a whole source says where a place of it is in the stored text", () => {
  const whole = wholeOfSource([
    { start: 100, finish: 110, section: "A", kind: "paragraph", text: "0123456789" },
    { start: 112, finish: 115, section: "A", kind: "table", text: "a|b" },
    { start: 120, finish: 125, section: "A", kind: "paragraph", text: "abcde" },
  ]);
  assert.equal(whole.text, "0123456789\n\nabcde");
  assert.equal(whole.storedPlace(3), 103);
  assert.equal(whole.storedPlace(14), 122);
});

test("with too few texts it says so, counts what there is, and drafts nothing", async () => {
  const { voice, done } = project(field(LEAST_FIELD_TEXTS - 1));
  try {
    const empty = await voice.get({});
    assert.deepEqual(
      { version: empty.version, text: empty.text, learned: empty.learned },
      { version: 0, text: "", learned: undefined },
    );
    const { learned, version } = await voice.learn({});
    assert.equal(version, 0, "learning does not write the page");
    assert.deepEqual(
      { texts: learned?.field.texts, least: learned?.field.least, enough: learned?.field.enough },
      { texts: 4, least: 5, enough: false },
    );
    assert.deepEqual(
      { texts: learned?.own.texts, enough: learned?.own.enough },
      { texts: 0, enough: false },
    );
    assert.ok((learned?.field.parts.whole?.sentences ?? 0) > 0);
    assert.deepEqual(await voice.draft(), { from: "none", text: [], sections: {} });
  } finally {
    done();
  }
});

test("it learns from the field by section, leaves out what the person leaves out, and the person's own weigh first", async () => {
  const sources = [
    ...field(6),
    sourceOf("S-0009", [["Métodos", "Se cortaron las probetas."]], "es"),
  ];
  const { voice, put, root, done } = project(sources);
  try {
    const first = await voice.learn({ leaveOut: ["main:S-0006"] });
    const learned = first.learned;
    assert.equal(learned?.at, NOW.toISOString());
    assert.equal(learned?.field.texts, 6);
    assert.equal(learned?.field.enough, true);
    assert.deepEqual(
      learned?.texts.find(({ id }) => id === "main:S-0006"),
      {
        id: "main:S-0006",
        kind: "source",
        title: "Title of S-0006",
        words: learned?.texts[0]?.words,
        used: false,
        leftOut: true,
        language: "en",
        library: "main",
        sourceId: "S-0006",
      },
    );
    const { methods, results, introduction, discussion } = learned?.field.parts ?? {};
    assert.equal(discussion, undefined);
    assert.equal(methods?.passive, 1);
    assert.equal(methods?.firstPerson, 0);
    assert.equal(methods?.past, 1);
    assert.ok((results?.firstPerson ?? 0) > 0);
    assert.equal(results?.citationsInSentence, 1);
    assert.equal(introduction?.citationsInSentence, 0);
    // The word lists are English: of the Spanish text only lengths are counted, and the middle of the English stays.
    assert.equal(learned?.texts.find(({ id }) => id === "main:S-0009")?.language, "es");

    const drafted = await voice.draft();
    assert.equal(drafted.from, "field");
    const said = drafted.text.map(sayIt);
    assert.match(
      said[0] ?? "",
      /^Sentences have about \d+ words; most have between \d+ and \d+\.$/,
    );
    assert.ok(said.includes("The passive is the usual form: about 73 of every hundred sentences."));
    assert.ok(
      drafted.text.every(({ text }) => !/\d/.test(text)),
      "a sentence is written once, with names",
    );
    // A section with enough sentences has lines of its own; the others have the whole text's.
    assert.deepEqual(Object.keys(drafted.sections), ["methods"]);
    assert.deepEqual(drafted.sections.methods?.map(sayIt), [
      "Sentences have about 7 words; most have between 6 and 7.",
      "The first person is hardly used.",
      "The passive is the usual form: about 100 of every hundred sentences.",
      "It is written in the past tense.",
    ]);

    // The lists are remembered, and a text of the person takes the lead.
    put(
      "paper/main.tex",
      "\\section{Results}\nWe see it grow. We measure it again. Our rate is constant.\n",
    );
    const again = await voice.learn({ own: ["paper/main.tex"] });
    assert.equal(again.learned?.texts.find(({ id }) => id === "main:S-0006")?.leftOut, true);
    assert.deepEqual(again.learned?.texts[0], {
      id: "paper/main.tex",
      kind: "own",
      title: "paper/main.tex",
      words: 12,
      used: true,
      leftOut: false,
      language: again.learned?.texts[0]?.language,
    });
    assert.equal(again.learned?.own.enough, true);
    const mine = await voice.draft();
    assert.equal(mine.from, "own");
    // Nothing of a source is kept: counts and titles only.
    const file = readFileSync(voicePath(root), "utf8");
    assert.ok(!file.includes("coupons") && !file.includes("crack grows"));
  } finally {
    done();
  }
});

test("a text of the person must be a text file of the project", async () => {
  const { voice, put, done } = project();
  try {
    put("data.csv", "a,b\n");
    await refused(
      voice.learn({ own: ["../outside.tex"] }),
      "rejected",
      /not a file of this project/,
    );
    await refused(voice.learn({ own: ["data.csv"] }), "rejected", /^data\.csv is not a LaTeX/);
    await refused(voice.learn({ own: ["gone.tex"] }), "not_found", /^no file gone\.tex$/);
  } finally {
    done();
  }
});

test("the words of a text of the person are counted as they are for learning, and nothing is kept", async () => {
  const { voice, root, put, done } = project();
  try {
    put("paper/main.tex", "\\section{Results}\nWe saw growth in all the coupons.\n");
    put("empty.md", "# Only a heading\n");
    assert.deepEqual(await voice.words({ path: "./paper/main.tex" }), {
      path: "paper/main.tex",
      words: 7,
    });
    assert.deepEqual(await voice.words({ path: "empty.md" }), { path: "empty.md", words: 0 });
    await refused(voice.words({ path: "data.csv" }), "rejected", /no other kind of file/);
    assert.equal(existsSync(voicePath(root)), false);
  } finally {
    done();
  }
});

test("the page is saved with a version, refuses an old base, keeps earlier versions and restores one", async () => {
  const { voice, root, done } = project();
  try {
    assert.equal(readVoiceText(root), undefined);
    const one = await voice.save({ text: " Short sentences. ", base: 0 });
    assert.deepEqual(
      { version: one.version, text: one.text, savedAt: one.savedAt, versions: one.versions },
      { version: 1, text: "Short sentences.", savedAt: NOW.toISOString(), versions: [] },
    );
    await refused(
      voice.save({ text: "Late.", base: 0 }),
      "conflict",
      /^the voice was changed since it was read: it is now version 1$/,
    );
    // The same text again is no new version.
    assert.equal((await voice.save({ text: "Short sentences.", base: 1 })).version, 1);
    const two = await voice.save({
      text: "Long sentences.",
      sections: { methods: "Past tense, passive.", results: " " },
      base: 1,
    });
    assert.deepEqual(two.sections, { methods: "Past tense, passive." });
    assert.deepEqual(two.versions, [{ version: 1, at: NOW.toISOString() }]);
    // What the writer is given is what was saved.
    assert.deepEqual(readVoiceText(root), {
      version: 2,
      text: "Long sentences.",
      sections: { methods: "Past tense, passive." },
    });
    const back = await voice.restore({ version: 1 });
    assert.deepEqual(
      { version: back.version, text: back.text, sections: back.sections },
      { version: 3, text: "Short sentences.", sections: {} },
    );
    assert.deepEqual(
      back.versions.map(({ version }) => version),
      [2, 1],
    );
    await refused(
      voice.restore({ version: 9 }),
      "not_found",
      /^no version 9 of the voice is kept$/,
    );
    await refused(
      voice.save({ text: "x".repeat(6001), base: 3 }),
      "rejected",
      /at most 6000 characters/,
    );
    // Earlier versions are bounded.
    let base = 3;
    for (let n = 0; n < 25; n++) base = (await voice.save({ text: `Text ${n}.`, base })).version;
    assert.equal((await voice.get({})).versions.length, 20);
    assert.ok(existsSync(voicePath(root)));
  } finally {
    done();
  }
});

test("one manuscript has a text of its own, which takes the place of the project's there", async () => {
  const { voice, root, done } = project();
  try {
    await voice.save({ text: "Short sentences.", base: 0 });
    const own = await voice.save({
      text: "First person.",
      sections: { results: "Present tense." },
      manuscript: "paper/main.tex",
      base: 1,
    });
    assert.equal(own.version, 2);
    assert.equal(own.text, "Short sentences.");
    assert.deepEqual(own.manuscript, {
      path: "paper/main.tex",
      text: "First person.",
      sections: { results: "Present tense." },
    });
    assert.deepEqual(own.manuscripts, ["paper/main.tex"]);
    assert.equal((await voice.get({ manuscript: "other.tex" })).manuscript, undefined);
    assert.deepEqual(voice.textFor("paper/main.tex"), {
      text: "First person.",
      sections: { results: "Present tense." },
    });
    assert.equal(voice.textFor("other.tex")?.text, "Short sentences.");
    assert.equal(readVoiceText(root, "paper/main.tex")?.text, "First person.");
    // Emptied, it has the project's again.
    const none = await voice.save({ text: "", manuscript: "paper/main.tex", base: 2 });
    assert.deepEqual(none.manuscripts, []);
    assert.equal(voice.textFor("paper/main.tex")?.text, "Short sentences.");
    await refused(
      voice.save({ text: "x", manuscript: "../away.tex", base: 3 }),
      "rejected",
      /not a file of this project/,
    );
  } finally {
    done();
  }
});

test("a file that is not a voice is refused and left as it is", async () => {
  const { voice, root, done } = project();
  try {
    mkdirSync(dirname(voicePath(root)), { recursive: true });
    writeFileSync(voicePath(root), "{ broken");
    await refused(voice.get({}), "rejected", /^The voice file of this project is not valid\.$/);
    await refused(voice.save({ text: "x", base: 0 }), "rejected", /not valid/);
    assert.equal(readFileSync(voicePath(root), "utf8"), "{ broken");
    assert.equal(voice.textFor("a.tex"), undefined);
  } finally {
    done();
  }
});

test("the runs a manuscript repeats from a source are found with the source and where they are in both", async () => {
  const sources = field(2);
  const { voice, put, done } = project(sources);
  try {
    const tex =
      "\\section{Results}\nIn our tests the \\emph{crack} grows by a fixed amount~\\cite{lee2019} in every block of the\nspectrum, as others saw.\nThey wrote ``the crack grows by a fixed amount in every block of the spectrum''.\n";
    put("paper/main.tex", tex);
    const found = await voice.copied({ path: "paper/main.tex" });
    assert.equal(found.sources, 2);
    assert.equal(found.truncated, false);
    assert.equal(found.runs.length, 1);
    const [run] = found.runs;
    assert.equal(run?.words, 13);
    assert.equal(run?.line, 2);
    assert.equal(tex.slice(run?.from, run?.to), run?.text);
    assert.match(run?.text ?? "", /^the \\emph\{crack\} grows[\s\S]*of the\nspectrum$/);
    assert.deepEqual(
      { id: run?.source.id, title: run?.source.title, library: run?.source.library },
      { id: "S-0001", title: "Title of S-0001", library: "main" },
    );
    // The place in the source is a place of its stored text.
    const stored = sources[0]?.parts.find(({ section }) => section === "3. Results");
    assert.equal(run?.source.from, (stored?.start ?? 0) + "3. Results\n\n".length);
    assert.equal(
      run?.source.to,
      (run?.source.from ?? 0) +
        "The crack grows by a fixed amount in every block of the spectrum".length,
    );
    put("notes.md", "Nothing here is taken from anybody at all, we think.\n");
    assert.deepEqual((await voice.copied({ path: "notes.md" })).runs, []);
    await refused(voice.copied({ path: "gone.tex" }), "not_found", /^no file gone\.tex$/);
  } finally {
    done();
  }
});

test("a comparison that takes too long says that it did not look at every source", async () => {
  const root = mkdtempSync(join(tmpdir(), "voice-slow-"));
  try {
    let time = 0;
    const voice = createVoice({
      projectDir: root,
      now: () => NOW,
      libraries: () => [{ id: "main", root: join(root, "library") }],
      fullTexts: async () => field(3),
      titles: () => new Map(),
      // Every look at the clock is a minute later.
      clock: () => (time += 60_000),
    });
    writeFileSync(
      join(root, "a.txt"),
      "The crack grows by a fixed amount in every block of the spectrum.",
    );
    const found = await voice.copied({ path: "a.txt" });
    assert.equal(found.truncated, true);
    assert.deepEqual(found.runs, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a suggestion is asked what it repeats from a source that the text it replaces did not", async () => {
  const { voice, done } = project(field(2));
  try {
    const copied = "the crack grows by a fixed amount in every block of the spectrum";
    const [run, ...rest] = await voice.repeated(`We saw that ${copied}.`, "We saw growth.");
    assert.deepEqual(rest, []);
    assert.deepEqual(run, {
      words: copied,
      count: 13,
      source: { id: "S-0001", title: "Title of S-0001", library: "main" },
    });
    // The person had written it already: the suggestion does not add it.
    assert.deepEqual(
      await voice.repeated(`Here ${copied}, as said.`, `We saw that ${copied}.`),
      [],
    );
    // Quoted, it is a quotation; short, it is nothing.
    assert.deepEqual(await voice.repeated(`They wrote \\enquote{${copied}}.`, "x"), []);
    assert.deepEqual(await voice.repeated("The crack grows.", "x"), []);
  } finally {
    done();
  }
});

test("a draft says nothing of how strongly results are stated", () => {
  const lines = draftLines(
    {
      sentences: 40,
      words: 800,
      sentenceWords: { middle: 21.5, low: 14, high: 28 },
      paragraphWords: 118,
      citations: 12,
      citationsInSentence: 0.25,
      firstPerson: 0.1,
      passive: 0.2,
      past: 0.5,
      caution: 12,
      emphasis: 9,
    },
    true,
  );
  assert.deepEqual(lines.map(sayIt), [
    "Sentences have about 22 words; most have between 14 and 28.",
    "Paragraphs have about 120 words.",
    "The first person is used now and then: in about 10 of every hundred sentences.",
    "The passive is used in about 20 of every hundred sentences.",
    "The past and the present tense are both used.",
    "A citation stands after the statement, between brackets.",
  ]);
  // In another language only what can be counted is said.
  assert.deepEqual(
    draftLines(
      {
        sentences: 9,
        words: 90,
        sentenceWords: { middle: 10, low: 8, high: 12 },
        paragraphWords: 45,
        citations: 0,
      },
      false,
    ).map(sayIt),
    ["Sentences have about 10 words; most have between 8 and 12."],
  );
});

test("the agent reads a manuscript with its voice, and a suggestion that repeats a source waits blocked, with the source", async () => {
  const { voice, root, put, done } = project(field(1));
  try {
    put("paper/main.tex", "\\section{Results}\nWe saw growth in all the coupons.\n");
    const service = createManuscriptService({
      projectDir: root,
      proposalsRoot: layoutRelative("proposals"),
      now: () => NOW,
      changed: () => undefined,
      voice,
    });
    const agent = service.portFor(() => []);
    assert.equal((await agent.read("paper/main.tex")).voice, undefined);
    await voice.save({
      text: "Short sentences.",
      sections: { results: "Present tense." },
      base: 0,
    });
    assert.deepEqual((await agent.read("paper/main.tex")).voice, {
      text: "Short sentences.",
      sections: { results: "Present tense." },
    });
    const change = { path: "paper/main.tex", quote: "We saw growth", prefix: "", suffix: "" };
    const copied = await agent.suggest({
      ...change,
      replacement: "The crack grows by a fixed amount in every block of the spectrum",
      why: "Closer to the field.",
    });
    assert.equal(copied.blocked, true);
    assert.deepEqual(
      copied.repeats?.map(({ count, source }) => [count, source.id, source.title]),
      [[13, "S-0001", "Title of S-0001"]],
    );
    // The person sees it with the source, and nobody can accept it.
    const rows = async () => (await service.proposals({ path: "paper/main.tex" })).proposals;
    const [row] = await rows();
    assert.deepEqual([row?.blocked, row?.invariants, row?.repeats], [true, [], copied.repeats]);
    const accept = service.decide({
      proposalId: copied.proposalId,
      decision: "accept",
      confirmed: true,
    });
    await assert.rejects(accept, /it repeats words of a source/);
    await service.decide({ proposalId: copied.proposalId, decision: "reject", confirmed: true });
    assert.deepEqual(
      (await rows()).map(({ status, blocked }) => [status, blocked]),
      [["rejected", undefined]],
    );
    const kept = await agent.suggest({
      ...change,
      replacement: "Growth was seen",
      why: "Passive, as the methods are.",
    });
    assert.equal(kept.blocked, false);
  } finally {
    done();
  }
});
