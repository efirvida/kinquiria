/**
 * The evidence of a review in words (ADR-0079 decision 5). A reviewer reads it in English; the page says it in the person's
 * language, so each sentence is kept as it is written here, with the values that go in it (ADR-0076 decision 5).
 */
import { type Evidence, type Sentence, sayIt } from "@kinquiria/core";

/** One sentence of the evidence. It is written as one plain text: scripts/i18n.mjs lists it to be translated. */
export const factSays = (text: string, values?: Sentence["values"]): Sentence =>
  values === undefined ? { text } : { text, values };

/** What a program of the application found; `how` is one sentence after another. */
export interface Fact {
  readonly kind: Evidence["kind"];
  readonly what: Sentence;
  readonly how: Sentence | readonly Sentence[];
  readonly outcome: Evidence["outcome"];
}
export const asEvidence = ({ kind, what, how, outcome }: Fact): Omit<Evidence, "id"> => {
  const all = "text" in how ? [how] : how;
  return {
    kind,
    what: sayIt(what),
    how: all.map(sayIt).join(" "),
    outcome,
    said: { what, how: all },
  };
};
export const numbered = (all: readonly Omit<Evidence, "id">[]): Evidence[] =>
  all.map((one, index) => ({ ...one, id: `e${index + 1}` }));

/** A finding on the numbers of a manuscript, with the words of the text it speaks of. */
export interface NumberFinding {
  readonly kind: string;
  readonly values: Readonly<Record<string, string>>;
  readonly passages: readonly { readonly quote: string }[];
}

/** Arithmetic that is wrong whatever the author meant; the others are questions, and are given as not settled. */
const WRONG = new Set(["test_differs", "percent_differs", "parts_differ"]);
type Values = Readonly<Record<string, string>>;
const ASKED: Readonly<Record<string, (values: Values) => Sentence>> = {
  test_differs: (v) => factSays("The text says p {reported}, and the statistic gives {again}.", v),
  percent_differs: (v) =>
    factSays("{part} of {whole} is {again} %, and the text says {written} %.", v),
  parts_differ: (v) => factSays("The parts of Table {table} add up to {total} %.", v),
  mean_impossible: (v) =>
    factSays("A mean of {mean} is not possible with n = {n} if the answers are whole numbers.", v),
  sizes_differ: (v) =>
    v["place"] === "table"
      ? factSays("The abstract says {abstract}, and Table {number} says {other}.", v)
      : v["place"] === "figure"
        ? factSays("The abstract says {abstract}, and Figure {number} says {other}.", v)
        : factSays("The abstract says {abstract}, and the methods say {other}.", v),
};
const MOST_SAID = 8;
/** What is said of a passage, and its words. */
const withWords = (said: Sentence, { passages: [passage] }: NumberFinding): Sentence[] =>
  passage === undefined
    ? [said]
    : [said, factSays("The passage: “{quote}”", { quote: passage.quote.slice(0, 200) })];

/** What the numbers of a manuscript say: those done again, those typed by hand, and the units beside them. */
export function numberFacts(found: readonly NumberFinding[]): Fact[] {
  const count = (kind: string) => Number(found.find((one) => one.kind === kind)?.values["n"] ?? 0);
  const facts: Fact[] = [];
  const typed = (what: Sentence, how: Fact["how"], outcome: Fact["outcome"]) =>
    facts.push({ kind: "typed_numbers", what, how, outcome });
  const asked = (wrong: boolean) =>
    found
      .filter(({ kind }) => ASKED[kind] !== undefined && WRONG.has(kind) === wrong)
      .slice(0, MOST_SAID)
      .flatMap((one) =>
        withWords((ASKED[one.kind] as (values: Values) => Sentence)(one.values), one),
      );
  const arithmetic = factSays("The arithmetic of the text is right");
  const [bad, open] = [asked(true), asked(false)];
  if (bad.length > 0) typed(arithmetic, bad, "failed");
  const again = count("tests_agree") + count("percents_agree");
  if (again > 0 && bad.length === 0)
    typed(
      arithmetic,
      factSays(
        "P-values and percentages done again, and the ones their statistics and counts give: {count}.",
        { count: again },
      ),
      "passed",
    );
  if (open.length > 0) typed(factSays("Numbers of the text to ask about"), open, "not_checked");
  const same = count("typed_same");
  if (same > 0)
    typed(
      factSays("Numbers typed by hand agree with the results"),
      factSays("Values of the claims, or of the tables that the project keeps: {count}.", {
        count: same,
      }),
      "passed",
    );
  const alone = count("typed_unlinked");
  if (alone > 0)
    typed(
      factSays("Numbers typed by hand that nothing in the project stands for"),
      factSays(
        "In no claim and no kept table, so nothing says where they come from: {count} numbers of the text.",
        { count: alone },
      ),
      "not_checked",
    );
  if (count("figures_unread") > 0)
    typed(
      factSays("Numbers of the text and of the figures"),
      factSays("What a figure shows is not read, so it was not compared with the text."),
      "not_checked",
    );
  const units = found.filter((one) => one.kind === "unit_differs");
  const unit = (how: Fact["how"], outcome: Fact["outcome"]) =>
    facts.push({
      kind: "units",
      what: factSays("The units agree with those of the tables"),
      how,
      outcome,
    });
  // A number typed by hand is the one of the table only by its digits: a question, and not a mistake.
  const linked = units.some(({ values }) => values["typed"] === undefined);
  if (units.length > 0)
    unit(
      units
        .slice(0, MOST_SAID)
        .flatMap((one) =>
          withWords(factSays("{value} is in {unit}, and the text says {said}.", one.values), one),
        ),
      linked ? "failed" : "not_checked",
    );
  else if (count("units_same") > 0)
    unit(
      factSays("Numbers that have in the text the unit their table gives: {count}.", {
        count: count("units_same"),
      }),
      "passed",
    );
  else
    unit(
      factSays("No number of the text comes from a kept table that gives its unit."),
      "not_checked",
    );
  return facts;
}
