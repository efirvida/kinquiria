import assert from "node:assert/strict";
import { test } from "node:test";
import { joinDocument } from "@kinquiria/formats";
import { checkNumbers, checkRequirements, claimLikeSentences, type JournalRules } from "./index.js";
import { pValue } from "./submission/probability.js";

const paper = (body: string, preamble = "") =>
  joinDocument(
    "main.tex",
    new Map([
      [
        "main.tex",
        `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`,
      ],
    ]),
  );
const numbers = (body: string, values: Parameters<typeof checkNumbers>[1] = []) =>
  checkNumbers(paper(body), values);
const of = (found: readonly { kind: string }[], kind: string) =>
  found.filter((one) => one.kind === kind);

import { unitBeside } from "./submission/units.js";

test("the probabilities are those of the tables", () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 5e-4, `${a} is not ${b}`);
  near(pValue("t", 2.048, [28]), 0.05);
  near(pValue("F", 4.0012, [1, 60]), 0.05);
  near(pValue("χ²", 3.841, [1]), 0.05);
  near(pValue("χ²", 18.307, [10]), 0.05);
  near(pValue("z", 1.96, []), 0.05);
  near(pValue("r", 0.361, [28]), 0.05);
});

test("a statistic that does not give its p-value is a question, with its sentence and the arithmetic", () => {
  const found = numbers(
    "The groups differed, $t(28) = 2.20$, $p = .036$. The effect held, t(28) = 2.20, p = .001. It is $\\chi^2(1, N = 90) = 3.84$, $p < .06$.",
  );
  assert.deepEqual(
    of(found, "tests_agree").map((one) => (one as { values?: unknown }).values),
    [{ n: "2" }],
  );
  const [wrong] = found.filter((one) => one.kind === "test_differs");
  assert.deepEqual(wrong?.values, { reported: "= .001", again: "0.0362" });
  assert.equal(wrong?.sum, "t(28) = 2.20\np = 0.0362");
  const text = paper(
    "The groups differed, $t(28) = 2.20$, $p = .036$. The effect held, t(28) = 2.20, p = .001. x",
  );
  const [again] = checkNumbers(text, []).filter((one) => one.kind === "test_differs");
  const span = again?.passages[0];
  assert.equal(text.text.slice(span?.from, span?.to), "The effect held, t(28) = 2.20, p = .001.");
});

test("Spanish decimals are read, and half of the probability is right in a test of one side", () => {
  assert.equal(of(numbers("Difieren, t(28) = 2,20; p = 0,036."), "tests_agree").length, 1);
  const one = "The rise was tested, t(28) = 2.20, p = .018";
  assert.equal(of(numbers(`${one}.`), "test_differs").length, 1);
  assert.equal(of(numbers(`${one}, one-tailed.`), "test_differs").length, 0);
});

test("a mean is only looked at where answers are whole numbers", () => {
  const said = "The mean = 3.47 (n = 20) was high.";
  assert.equal(of(numbers(said), "mean_impossible").length, 0);
  const [found] = numbers(`Answers were on a 5-point scale. ${said}`).filter(
    (one) => one.kind === "mean_impossible",
  );
  assert.equal(found?.sum, "69 / 20 = 3.45\n70 / 20 = 3.50");
  assert.equal(
    of(numbers("On a 5-point scale the mean = 3.45 (n = 20)."), "mean_impossible").length,
    0,
  );
});

test("percentages are those of their counts, and the parts of a table make a hundred", () => {
  const found = numbers(
    "Of them 12 of 48 coupons (25\\%) failed early and 7 of 48 (15.6\\%) late.\n" +
      "\\begin{table}\\begin{tabular}{lr}\nMode & Share (\\%) \\\\ \\hline\nInterface & 61.0 \\\\\nCohesive & 27.4 \\\\\nMixed & 10.7 \\\\\nTotal & 100 \\\\\n\\end{tabular}\\end{table}",
  );
  assert.equal(of(found, "percents_agree").length, 1);
  assert.equal(found.find((one) => one.kind === "percent_differs")?.sum, "7 / 48 = 14.6 %");
  const parts = found.find((one) => one.kind === "parts_differ");
  assert.deepEqual(parts?.values, { table: "1", total: "99.1", room: "0.15" });
  assert.equal(parts?.sum, "61.0 + 27.4 + 10.7 = 99.1");
  const rounded =
    "\\begin{table}\\begin{tabular}{lr}a & \\% \\\\ x & 33.3 \\\\ y & 33.3 \\\\ z & 33.3 \\\\\\end{tabular}\\end{table}";
  assert.equal(of(numbers(rounded), "parts_differ").length, 0);
});

test("the sample of the abstract is compared with each table", () => {
  const abstract = "\\begin{abstract}Across 48 coupons life rose.\\end{abstract}\n";
  const table = (n: number) =>
    `\\begin{table}\\caption{Fit, $n = ${n}$}\\begin{tabular}{l}a\\end{tabular}\\end{table}`;
  const [found] = numbers(abstract + table(48) + table(46)).filter(
    (one) => one.kind === "sizes_differ",
  );
  assert.deepEqual(found?.values, {
    abstract: "48 coupons",
    place: "table",
    number: "2",
    other: "46",
  });
  assert.equal(found?.sum, "48 − 46 = 2");
  const groups = `${abstract}\\section{Methods}\nWe used 16 coupons, 16 coupons and 16 coupons.`;
  assert.equal(of(numbers(groups), "sizes_differ").length, 0);
});

test("values are those of the claims, and what cannot be read is said to be not checked", () => {
  const found = numbers(
    "Life is \\kqvalue{C-004/mean} and \\kqvalue{C-009/n}. We typed 231400 and 77.5.\n\\begin{table}\\includegraphics{t.png}\\end{table}\\kqtable{R-1}",
    [
      { name: "C-004/mean", value: "231400" },
      { name: "C-009/n", reason: "it changed" },
    ],
  );
  assert.deepEqual(
    found.map(({ kind, state }) => [kind, state]),
    [
      ["value_lost", "look"],
      ["values_same", "there"],
      ["typed_same", "there"],
      ["typed_unlinked", "unchecked"],
      ["table_image", "unchecked"],
      ["tables_kept", "unchecked"],
    ],
  );
});

test("a number whose table was kept again says what the newer one has", () => {
  const with_ = (value?: string) =>
    numbers("The slope is \\kqvalue{V-12345678/value} here.", [
      {
        name: "V-12345678/value",
        value: "0.709",
        newer: { title: "Fit", ...(value === undefined ? {} : { value }) },
      },
    ]).filter(({ kind }) => kind === "value_newer");
  assert.deepEqual(with_("0.722")[0]?.values, { value: "0.709", title: "Fit", now: "0.722" });
  assert.equal(with_()[0]?.values.now, "");
});

test("a number of a kept table is linked, with the uncertainty beside it, and is not one typed by hand", () => {
  const found = numbers(
    "The slope is \\kqvalue{V-12345678/value}~$\\pm$~\\kqvalue{V-12345678/uncertainty} here.",
    [
      { name: "V-12345678/value", value: "0.709" },
      { name: "V-12345678/uncertainty", value: "0.012" },
    ],
  );
  assert.deepEqual(
    found.map(({ kind, values }) => [kind, values]),
    [["values_same", { n: "2" }]],
  );
});

const RULES: JournalRules = { sections: [], statements: [], formats: [] };
test("the rules of a journal: words, sections, statements, style and formats", () => {
  const document = paper(
    "\\begin{abstract}One two three four $x^2$.\\end{abstract}\n\\section{Materials and methods}\nFive words are in here \\cite{a}.\n\\begin{figure}\\includegraphics{a.png}\\caption{Not counted}\\end{figure}\n\\includegraphics{b}\n\\section*{Data availability}\nOn request.\n\\bibliographystyle{plain}",
  );
  const found = checkRequirements(document, {
    ...RULES,
    abstractWords: 3,
    textWords: 100,
    figures: 1,
    sections: [{ name: "Methods", words: 5 }, { name: "Discussion" }],
    statements: ["Availability of data", "Competing interests"],
    style: "elsarticle-num",
    formats: ["tiff", "pdf"],
  });
  assert.deepEqual(
    found.map(({ kind, state }) => [kind, state]),
    [
      ["words_over", "look"],
      ["words_within", "there"],
      ["words_within", "there"],
      ["section_absent", "look"],
      ["count_within", "there"],
      ["statement_there", "there"],
      ["statement_absent", "look"],
      ["style_other", "look"],
      ["format_other", "look"],
      ["format_unread", "unchecked"],
    ],
  );
  assert.deepEqual(found[0]?.values, { part: "abstract", words: "4", limit: "3", over: "1" });
  // The headings, the caption and the citation are not text of the paper: what is left are the two bodies.
  assert.equal(found[1]?.values.words, "7");
});

test("no abstract is not an abstract that fits", () => {
  const [found] = checkRequirements(paper("Text."), { ...RULES, abstractWords: 100 });
  assert.equal(found?.state, "unchecked");
});

test("sentences that read like a claim and rest on nothing", () => {
  const document = paper(
    "\\section{Results}\nThese results show that the layup is robust. Life was significantly longer \\cite{a}. We cast three plates. It is longer than \\kqvalue{C-1/n}.",
  );
  const found = claimLikeSentences(document, 5).map(({ from, to }) =>
    document.text.slice(from, to),
  );
  assert.deepEqual(found, ["These results show that the layup is robust."]);
});

test("the unit beside a number is the one its table gives, however it is written", () => {
  const values = [
    { name: "V-1/value", value: "27.4", unit: "MPa" },
    { name: "V-2/value", value: "30", unit: "%" },
    { name: "V-3/value", value: "118", unit: "°C" },
  ];
  const units = (body: string) =>
    numbers(body, values)
      .filter(({ kind }) => kind.startsWith("unit"))
      .map(({ kind, values: said }) => [kind, said["n"] ?? said["said"]]);
  for (const body of [
    "It was \\kqvalue{V-1/value}~MPa.",
    "It was 27.4\\,MPa here.",
    "It was \\SI{27.4}{\\mega\\pascal}.",
    "It was $27.4\\,\\mathrm{MPa}$.",
    "It was \\kqvalue{V-2/value}\\,\\% more.",
    "At 118 $^\\circ$C it broke.",
  ])
    assert.deepEqual(units(body), [["units_same", "1"]], body);
  assert.deepEqual(units("It was \\kqvalue{V-1/value}~kPa."), [["unit_differs", "kPa"]]);
  // Typed by hand, only its digits link them: another size of the same is asked about, another thing is another number.
  assert.deepEqual(units("It was 27.4 kPa."), [["unit_differs", "kPa"]]);
  assert.deepEqual(units("It was 27.4 \\% more."), []);
  // A word is no unit, and a short number is also a count of something else.
  assert.deepEqual(units("It was 27.4 in the end. The joint has 30 mm."), []);
});

test("a unit is read whole: its powers, what divides, and the others that are the same", () => {
  const beside = (after: string, unit: string) => {
    const said = unitBeside(after, unit);
    return said === undefined || said.same ? said?.same : said.said;
  };
  for (const [text, unit] of [
    [" m s$^{-1}$", "m/s"],
    ["\\,kg m$^{-3}$", "kg/m3"],
    [" N/mm²", "MPa"],
    [" W/(m K)", "W m^{-1} K^{-1}"],
    ["}{\\meter\\per\\second\\squared}", "m/s2"],
    [" kWh", "kWh"],
    [" cycles", "cycles"],
    [" min.", "min"],
    [" m, and 30 m", "m"],
    [" m-30 m", "m"],
  ] as const)
    assert.equal(beside(text, unit), true, `${text} is ${unit}`);
  for (const [text, unit, said] of [
    [" m/s", "m", "m/s"],
    [" kg/m³", "kg", "kg/m3"],
    [" m$^{-2}$", "m", "m-2"],
    [" W/(m K)", "W", "W/(m K)"],
    [" mm", "min", "mm"],
  ] as const)
    assert.equal(beside(text, unit), said);
  // What is not known whole says nothing.
  for (const [text, unit] of [
    [" m/year", "m"],
    [" W/m2 K", "W/(m2 K)"],
    [" cycles/s", "cycles"],
    [" cyclesome", "cycles"],
  ] as const)
    assert.equal(beside(text, unit), undefined, text);
});
