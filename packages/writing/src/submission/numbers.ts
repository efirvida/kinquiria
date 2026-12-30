/**
 * The numbers of a manuscript, done again (ADR-0023 decision 3): what a statistic gives as its p-value, whether a mean is
 * possible, percentages against their counts and their sums, and the size of the sample from one place to another. All of it
 * reads the text with patterns, so it misses what is written in another way: a finding is a question.
 */
import {
  abstractOf,
  argumentsOf,
  environmentsOf,
  type LatexDocument,
  proseOf,
  type Span,
  sectionsOf,
} from "@kinquiria/formats";
import { finding, type SubmissionFinding, sentenceAt } from "./finding.js";
import { pValue, type TestName } from "./probability.js";
import { COUNTED, sameHeading } from "./requirements.js";
import { unitBeside } from "./units.js";

export type NumberKind =
  | "test_differs"
  | "tests_agree"
  | "mean_impossible"
  | "percent_differs"
  | "percents_agree"
  | "parts_differ"
  | "sizes_differ"
  | "value_lost"
  | "value_newer"
  | "result_newer"
  | "value_old_data"
  | "result_old_data"
  | "values_same"
  | "typed_same"
  | "typed_unlinked"
  | "unit_differs"
  | "units_same"
  | "table_image"
  | "tables_kept"
  | "figures_unread";

const NUMBER = String.raw`[-−]?(?:\d+[.,]\d+|\d+|[.,]\d+)`;
const toNumber = (text: string): number => Number(text.replace("−", "-").replace(",", "."));
const decimalsOf = (text: string): number => /[.,](\d+)$/.exec(text)?.[1]?.length ?? 0;
const unit = (decimals: number) => 0.5 * 10 ** -decimals;
const spanOf = (match: RegExpMatchArray): Span => ({
  from: match.index as number,
  to: (match.index as number) + match[0].length,
});
/** As it is printed: up to four decimals, and no zeros at the end. */
const shown = (value: number, decimals = 4): string =>
  value > 0 && value < 0.0001 ? "< 0.0001" : `${Number(value.toFixed(decimals))}`;

type Found = SubmissionFinding<NumberKind>;

/** "t(28) = 2.20, p = .036", in APA's way or near it. */
function checkTests(prose: string): Found[] {
  const pattern = new RegExp(
    String.raw`(?<![A-Za-z])(t|F|r|z|Z|χ\s*\^?\s*[2²]|[Χχ]²)\s*(?:\(\s*(\d+(?:\.\d+)?)\s*(?:[,;]\s*(?:[nN]\s*=\s*)?(\d+(?:\.\d+)?)\s*)?\))?\s*=\s*(${NUMBER})\s*[,;]?\s*(?:and\s+|y\s+|con\s+|with\s+)?\(?\s*p\s*([=<>])\s*(${NUMBER})`,
    "g",
  );
  // A test that looks at one side has half the probability: with these words in the text, half is right too.
  const oneSided = /one[- ](?:tailed|sided)|una cola|unilateral/i.test(prose);
  const out: Found[] = [];
  let agree = 0;
  for (const match of prose.matchAll(pattern)) {
    const [, named = "", one, two, value = "", sign = "=", reported = ""] = match;
    const test: TestName = /[χΧ]/.test(named) ? "χ²" : named === "Z" ? "z" : (named as TestName);
    if (test !== "z" && one === undefined) continue;
    if (test === "F" && two === undefined) continue;
    if (test === "r" && Math.abs(toNumber(value)) > 1) continue;
    const df = [one, two].flatMap((d) => (d === undefined ? [] : [Number(d)]));
    // What was rounded to be printed could have been anything that rounds to it.
    const half = unit(decimalsOf(value));
    const size = Math.abs(toNumber(value));
    const high = pValue(test, Math.max(0, size - half), df);
    const low = pValue(test, test === "r" ? Math.min(1, size + half) : size + half, df);
    const p = toNumber(reported);
    const slack = unit(decimalsOf(reported)) + 1e-9;
    const fits = (from: number, to: number) =>
      sign === "="
        ? p === 0
          ? from <= slack
          : p >= from - slack && p <= to + slack
        : sign === "<"
          ? from < p
          : to > p;
    if (fits(low, high) || (oneSided && fits(low / 2, high / 2))) {
      agree++;
      continue;
    }
    const again = pValue(test, size, df);
    const written = match[0].replace(/\s+/g, " ").trim();
    out.push(
      finding(
        "test_differs",
        "look",
        { reported: `${sign} ${reported}`, again: shown(again) },
        {
          key: written,
          passages: [sentenceAt(prose, spanOf(match))],
          sum: `${test}${df.length === 0 ? "" : `(${df.join(", ")})`} = ${value}\np = ${shown(again)}`,
        },
      ),
    );
  }
  if (agree > 0) out.push(finding("tests_agree", "there", { n: agree }));
  return out;
}

/** A mean of whole numbers from so many answers cannot be anything (GRIM). Only where the text speaks of such a scale. */
function checkMeans(prose: string): Found[] {
  if (
    !/Likert|\b(?:\d+|five|six|seven|nine|ten|cinco|siete|diez)[- ](?:point|puntos)\b/i.test(prose)
  )
    return [];
  const mean =
    /(?:\bM|\bmean|\bmedia)\s*(?:=|of|de|was|fue)\s*(\d+[.,]\d{1,3})(?![\d])[^.;]{0,60}?\b[nN]\s*=\s*(\d+)/g;
  return [...prose.matchAll(mean)].flatMap((match) => {
    const [, value = "", count = ""] = match;
    const n = Number(count);
    const decimals = decimalsOf(value);
    if (n === 0 || n >= 10 ** decimals) return [];
    const near = Math.round(toNumber(value) * n);
    const possible = [near - 1, near, near + 1].some(
      (total) => Math.abs(total / n - toNumber(value)) <= unit(decimals) + 1e-9,
    );
    if (possible) return [];
    const around = [near / n, (near + (near / n < toNumber(value) ? 1 : -1)) / n].sort(
      (a, b) => a - b,
    );
    return [
      finding(
        "mean_impossible" as const,
        "look",
        { mean: value, n },
        {
          key: `${value}/${n}`,
          passages: [sentenceAt(prose, spanOf(match))],
          sum: around
            .map((one) => `${Math.round(one * n)} / ${n} = ${one.toFixed(decimals)}`)
            .join("\n"),
        },
      ),
    ];
  });
}

/** "12 of 48 (25 %)". */
function checkPercents(prose: string): Found[] {
  const pattern =
    /(?<![\d.,])(\d+)\s*(?:of|out of|de|\/)\s*(?:the\s+|los\s+|las\s+)?(\d+)\s*(?:[\p{L}-]+\s*){0,3}\(\s*(\d+(?:[.,]\d+)?)\s*%/gu;
  const out: Found[] = [];
  let agree = 0;
  for (const match of prose.matchAll(pattern)) {
    const [, part = "", whole = "", written = ""] = match;
    if (Number(whole) === 0) continue;
    const again = (100 * Number(part)) / Number(whole);
    if (Math.abs(again - toNumber(written)) <= unit(decimalsOf(written)) + 1e-9) {
      agree++;
      continue;
    }
    out.push(
      finding(
        "percent_differs",
        "look",
        { part, whole, written, again: again.toFixed(Math.max(1, decimalsOf(written))) },
        {
          key: `${part}/${whole}/${written}`,
          passages: [sentenceAt(prose, spanOf(match))],
          sum: `${part} / ${whole} = ${again.toFixed(Math.max(1, decimalsOf(written)))} %`,
        },
      ),
    );
  }
  if (agree > 0) out.push(finding("percents_agree", "there", { n: agree }));
  return out;
}

interface Cell extends Span {
  readonly text: string;
}
/** The rows and cells of the first `tabular` of a stretch. */
function cellsOf(document: LatexDocument, table: Span): Cell[][] {
  const part = document.visible.slice(table.from, table.to);
  const [grid] = environmentsOf(part, ["tabular", "tabularx", "tabulary", "longtable"]);
  if (grid === undefined) return [];
  const prose = proseOf(part.replace(/\\\\/g, "\u0001\u0001"), { formulas: true });
  const rows: Cell[][] = [];
  let at = grid.from;
  for (const row of prose.slice(grid.from, grid.to).split("\u0001\u0001")) {
    let cell = at;
    rows.push(
      // `\&` is a sign of the text, and `proseOf` leaves it as one: the raw text says which ones separate cells.
      splitCells(row, part.slice(at, at + row.length)).map((text) => {
        const span = {
          from: table.from + cell,
          to: table.from + cell + text.length,
          text: text.trim(),
        };
        cell += text.length + 1;
        return span;
      }),
    );
    at += row.length + 2;
  }
  return rows;
}
function splitCells(prose: string, raw: string): string[] {
  const cells: string[] = [];
  let from = 0;
  for (let i = 0; i < raw.length; i++)
    if (raw[i] === "&" && raw[i - 1] !== "\\") {
      cells.push(prose.slice(from, i));
      from = i + 1;
    }
  cells.push(prose.slice(from));
  return cells;
}

const TOTAL = /^(total|sum|all|todos?|todas?|suma)\b/i;
/** The percentages of a column that nearly make a hundred, and by more than rounding explains do not. */
function checkParts(document: LatexDocument, tables: readonly (Span & { n: number })[]): Found[] {
  return tables.flatMap((table) => {
    const [head, ...rows] = cellsOf(document, table).filter((row) =>
      row.some(({ text }) => text !== ""),
    );
    if (head === undefined) return [];
    return head.flatMap((title, column) => {
      const parts = rows
        .filter((row) => !TOTAL.test(row[0]?.text ?? ""))
        .flatMap((row) => row[column] ?? [])
        .filter(({ text }) => text !== "");
      const read = parts.map(({ text }) => /^(\d+(?:[.,]\d+)?)\s*(%?)$/.exec(text));
      if (parts.length < 2 || read.some((one) => one === null)) return [];
      if (!title.text.includes("%") && read.some((one) => one?.[2] !== "%")) return [];
      const values = read.map((one) => one?.[1] as string);
      const total = values.reduce((sum, one) => sum + toNumber(one), 0);
      const decimals = Math.max(...values.map(decimalsOf));
      const room = values.reduce((sum, one) => sum + unit(decimalsOf(one)), 0);
      const off = Math.abs(total - 100);
      if (off <= room + 1e-9 || off > 5) return [];
      const said = total.toFixed(decimals);
      const from = parts[0] as Cell;
      return [
        finding(
          "parts_differ" as const,
          "look",
          { table: table.n, total: said, room: Number(room.toFixed(4)) },
          {
            key: `${table.n}/${column}`,
            passages: [{ from: from.from, to: from.to }],
            sum: `${values.join(" + ")} = ${said}`,
          },
        ),
      ];
    });
  });
}

/** What a study counts as one of its sample. */
const UNITS =
  "participants?|patients?|subjects?|respondents?|volunteers?|samples?|specimens?|coupons?|animals?|mice|rats?|studies|articles?|trials?|interviews?|students?|children|adults?|women|men|images?|observations?|cases|records?|participantes?|pacientes?|sujetos?|voluntari[oa]s?|muestras?|probetas?|animales|ratones|ratas?|estudios?|artículos?|ensayos?|entrevistas?|estudiantes?|niñ[oa]s?|adultos?|mujeres|hombres|imágenes|observaciones|casos|registros?";
interface Size extends Span {
  readonly n: number;
  readonly said: string;
}
function sizesIn(prose: string, { from, to }: Span): Size[] {
  const pattern = new RegExp(
    String.raw`(?<![\d.,])(\d{1,3}(?:[, ]\d{3})+|\d+)\s+(?:[\p{L}-]+\s+){0,1}?(?:${UNITS})(?!\p{L})|(?<!\p{L})[nN]\s*=\s*(\d{1,3}(?:,\d{3})+|\d+)`,
    "gu",
  );
  return [...prose.slice(from, to).matchAll(pattern)].map((match) => ({
    n: Number((match[1] ?? match[2] ?? "").replace(/[, ]/g, "")),
    said: match[1] === undefined ? (match[2] as string) : match[0].replace(/\s+/g, " "),
    from: from + match.index,
    to: from + match.index + match[0].length,
  }));
}
/** The sample of the abstract against the methods, the tables and what the figures say under them. */
function checkSizes(
  document: LatexDocument,
  tables: readonly (Span & { n: number })[],
  figures: readonly (Span & { n: number })[],
): Found[] {
  const { visible } = document;
  const prose = proseOf(visible, { formulas: true });
  const abstract = abstractOf(visible);
  if (abstract === undefined) return [];
  const stated = sizesIn(prose, abstract);
  const largest = stated.reduce<Size | undefined>(
    (a, b) => (a === undefined || b.n > a.n ? b : a),
    undefined,
  );
  if (largest === undefined) return [];
  const methods = sectionsOf(visible).find(({ title }) => sameHeading("methods", title));
  const places: { place: string; number: number; span: Span }[] = [
    ...(methods === undefined ? [] : [{ place: "methods", number: 0, span: methods }]),
    ...tables.map((span) => ({ place: "table", number: span.n, span })),
    ...figures.flatMap(({ n, ...span }) =>
      argumentsOf(visible.slice(0, span.to), ["caption"])
        .filter(({ from }) => from > span.from)
        .map((caption) => ({ place: "figure", number: n, span: caption })),
    ),
  ];
  return places.flatMap(({ place, number, span }) => {
    const here = sizesIn(prose, span);
    const total = here.reduce((sum, one) => sum + one.n, 0);
    const other = here.reduce<Size | undefined>(
      (a, b) => (a === undefined || b.n > a.n ? b : a),
      undefined,
    );
    if (
      other === undefined ||
      total === largest.n ||
      here.some(({ n }) => stated.some((one) => one.n === n))
    )
      return [];
    const [more, less] = [Math.max(largest.n, other.n), Math.min(largest.n, other.n)];
    return [
      finding(
        "sizes_differ" as const,
        "look",
        { abstract: largest.said, place, number, other: other.n },
        {
          key: `${place}${number}/${largest.n}/${other.n}`,
          passages: [sentenceAt(document.text, largest), sentenceAt(document.text, other)],
          sum: `${more} − ${less} = ${more - less}`,
        },
      ),
    ];
  });
}

/** A value of an accepted claim or a number of a kept table, as `\kqvalue` prints it. */
export interface ClaimValue {
  /** `C-004/mean`, `V-3f1a09c2/value`. */
  readonly name: string;
  readonly value?: string;
  /** The unit its table gives it. */
  readonly unit?: string;
  /** Why it cannot be printed, in words. */
  readonly reason?: string;
  /** Its table was kept again since, and says this in its place; no `value` when it does not have the number. */
  readonly newer?: { readonly title: string; readonly value?: string };
  /** The files its table was made with that changed since. */
  readonly oldData?: readonly string[];
}
/** A kept figure or table, by the name the text gives it, that has a newer one from the same place, or was made with data that changed. */
export type NewerResult = { readonly id: string; readonly title: string } & (
  | { readonly newer: string }
  | { readonly oldData: readonly string[] }
);
/** The numbers written in the text itself, in the order they come. */
function numbersTyped(document: LatexDocument, prose: string): (Span & { text: string })[] {
  const { from, to } = environmentsOf(document.visible, ["document"])[0] ?? {
    from: 0,
    to: document.visible.length,
  };
  return [
    ...prose.slice(from, to).matchAll(/(?<![\p{L}\d.,/-])\d+(?:[,.]\d+)*(?![\p{L}\d/-])/gu),
  ].map((match) => ({
    text: match[0],
    from: from + match.index,
    to: from + match.index + match[0].length,
  }));
}

/** Digits that make a number its own: 30 is also a count of other things, 27.4 hardly is. */
const OWN_DIGITS = 3;
/** The unit written beside the numbers that come from a table which gives one. */
function checkUnits(
  document: LatexDocument,
  values: readonly ClaimValue[],
  named: readonly (Span & { readonly at: number })[],
): Found[] {
  const { visible } = document;
  // Formulas too: a number with its unit is often one.
  const typed = numbersTyped(document, proseOf(visible, { formulas: true }));
  const withUnit = values.filter((one) => one.unit !== undefined && one.value !== undefined);
  const digits = (text: string) => text.replace(/\D/g, "").replace(/^0+/, "").length;
  const plain = (text: string) => text.replace(/[\s,]/g, "");
  const places = [
    ...named.map((span) => ({
      linked: true,
      of: withUnit.filter(({ name }) => name === visible.slice(span.from, span.to).trim()),
      span: { from: span.at, to: span.to + 1 },
    })),
    ...typed
      .filter(({ text }) => digits(text) >= OWN_DIGITS)
      .map((span) => ({
        linked: false,
        of: withUnit.filter(({ value }) => plain(value as string) === plain(span.text)),
        span: { from: span.from, to: span.to },
      })),
  ];
  let same = 0;
  const wrong = places.flatMap(({ of, linked, span }) => {
    const beside = of.map((one) => ({
      one,
      said: unitBeside(visible.slice(span.to), one.unit as string),
    }));
    if (beside.some(({ said }) => said?.same === true)) {
      same++;
      return [];
    }
    // Only its digits say that a typed number is the one of the table: 100 m has nothing to do with 100 %.
    const first = beside.find(({ said }) => said?.same === false && (linked || said.kind));
    if (first?.said === undefined || first.said.same) return [];
    const { value = "", unit = "", name } = first.one;
    return [
      finding(
        "unit_differs" as const,
        "look",
        { value, said: first.said.said, unit, ...(linked ? {} : { typed: "yes" }) },
        { key: `${name}/${first.said.said}`, passages: [sentenceAt(document.text, span)] },
      ),
    ];
  });
  return [...wrong, ...(same === 0 ? [] : [finding("units_same" as const, "there", { n: same })])];
}
const apart = (spans: readonly Span[]): Span[] =>
  spans.filter(({ from }, i) => spans.findIndex((one) => one.from === from) === i);
function checkValues(document: LatexDocument, values: readonly ClaimValue[]): Found[] {
  const { visible } = document;
  const known = new Map(values.map((one) => [one.name, one]));
  const out: Found[] = [];
  const used = argumentsOf(visible, ["kqvalue"]);
  let same = 0;
  for (const span of used) {
    const name = visible.slice(span.from, span.to).trim();
    const value = known.get(name);
    if (value?.value !== undefined) {
      same++;
      if (value.newer !== undefined)
        out.push(
          finding(
            "value_newer",
            "look",
            { value: value.value, title: value.newer.title, now: value.newer.value ?? "" },
            { key: name, passages: [{ from: span.at, to: span.to + 1 }] },
          ),
        );
      else if (value.oldData !== undefined)
        out.push(
          finding(
            "value_old_data",
            "look",
            { value: value.value, data: value.oldData.join(", ") },
            { key: name, passages: [{ from: span.at, to: span.to + 1 }] },
          ),
        );
    } else
      out.push(
        finding(
          "value_lost",
          "look",
          { name, reason: value?.reason ?? "" },
          { key: name, passages: [{ from: span.at, to: span.to + 1 }] },
        ),
      );
  }
  if (same > 0) out.push(finding("values_same", "there", { n: same }));

  // Numbers typed by hand: those a claim has too, and those nothing in the project stands for.
  const plain = new Set(
    values.flatMap(({ value }) => (value === undefined ? [] : [value.replace(/[\s,]/g, "")])),
  );
  const typed = numbersTyped(document, proseOf(visible))
    // A count of a few, a year and a number of the text itself are not results.
    .filter(({ text }) => text.replace(/\D/g, "").length >= 2 && !/^(19|20)\d\d$/.test(text));
  const alike = typed.filter(({ text }) => plain.has(text.replace(/,/g, "")));
  const alone = typed.filter((one) => !alike.includes(one));
  if (alike.length > 0) out.push(finding("typed_same", "there", { n: alike.length }));
  out.push(...checkUnits(document, values, used));
  if (alone.length > 0)
    out.push(
      finding(
        "typed_unlinked",
        "unchecked",
        { n: alone.length },
        { passages: apart(alone.map((span) => sentenceAt(document.text, span))).slice(0, 5) },
      ),
    );
  return out;
}

/** The kept figures and tables of the text that were kept again since, or whose data changed: the PDF goes on with the ones it names. */
function checkResults(document: LatexDocument, results: readonly NewerResult[]): Found[] {
  const known = new Map(results.map((one) => [one.id, one]));
  return argumentsOf(document.visible, ["kqfigure", "kqtable"]).flatMap((span) => {
    const one = known.get(document.visible.slice(span.from, span.to).trim());
    return one === undefined
      ? []
      : [
          finding(
            "newer" in one ? ("result_newer" as const) : ("result_old_data" as const),
            "look",
            {
              title: one.title,
              ...("newer" in one ? { newer: one.newer } : { data: one.oldData.join(", ") }),
            },
            { key: one.id, passages: [{ from: span.at, to: span.to + 1 }] },
          ),
        ];
  });
}

export function checkNumbers(
  document: LatexDocument,
  values: readonly ClaimValue[],
  results: readonly NewerResult[] = [],
): Found[] {
  const { visible } = document;
  const numbered = (names: readonly string[]) =>
    environmentsOf(visible, names).map(({ from, to }, i) => ({ from, to, n: i + 1 }));
  const tables = numbered(COUNTED.tables);
  const figures = numbered(COUNTED.figures);
  // χ is a command of the formulas, and the name of a test.
  const prose = proseOf(visible.replace(/\\chi(?![A-Za-z])/g, "χ   "), { formulas: true });
  const inside = (span: Span, commands: readonly string[]) =>
    argumentsOf(visible.slice(span.from, span.to), commands).length > 0;
  const images = tables.filter(
    (one) => inside(one, ["includegraphics", "kqfigure"]) && cellsOf(document, one).length === 0,
  );
  const kept = argumentsOf(visible, ["kqtable"]).length;
  return [
    ...checkTests(prose),
    ...checkMeans(prose),
    ...checkPercents(prose),
    ...checkSizes(document, tables, figures),
    ...checkParts(document, tables),
    ...checkValues(document, values),
    ...checkResults(document, results),
    ...images.map((one) =>
      finding("table_image" as const, "unchecked", { table: one.n }, { key: `${one.n}` }),
    ),
    ...(kept === 0 ? [] : [finding("tables_kept" as const, "unchecked", { n: kept })]),
    ...(figures.length === 0
      ? []
      : [finding("figures_unread" as const, "unchecked", { n: figures.length })]),
  ];
}
