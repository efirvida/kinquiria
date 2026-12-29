/**
 * The rules of a journal, as data a person gave with their source and date (ADR-0023 decision 1), and what of them can be
 * read in the text. What cannot be read is said to be not checked.
 */
import {
  abstractOf,
  argumentsOf,
  bodyOf,
  countWords,
  environmentsOf,
  type FigureSizes,
  FLOATS,
  type LatexDocument,
  proseOf,
  type SectionSpan,
  type Span,
  sectionsOf,
} from "@kinquiria/formats";
import { finding, type SubmissionFinding } from "./finding.js";

export interface JournalRules {
  readonly abstractWords?: number;
  readonly textWords?: number;
  readonly figures?: number;
  readonly tables?: number;
  /** The sections it asks for, each with the most words it may have when the rules say so. */
  readonly sections: readonly { readonly name: string; readonly words?: number }[];
  /** The statements it asks for, in the words of the rules: "Data availability". */
  readonly statements: readonly string[];
  /** The style of the bibliography, by the name LaTeX gives it: `elsarticle-num`. */
  readonly style?: string;
  /** The formats a figure may have: `pdf`, `tiff`. */
  readonly formats: readonly string[];
  /** The sizes it asks of a figure. A figure of several panels is measured against them (ADR-0088); the text says none of them. */
  readonly figureSizes?: FigureSizes;
}
export type RequirementKind =
  | "words_over"
  | "words_within"
  | "words_unread"
  | "count_over"
  | "count_within"
  | "section_absent"
  | "section_there"
  | "statement_absent"
  | "statement_there"
  | "style_other"
  | "style_same"
  | "style_unread"
  | "format_other"
  | "format_same"
  | "format_unread";

const plain = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** What different journals and languages call the same thing. */
const SAME: readonly RegExp[] = [
  /\b(introduc)/,
  /\b(method|metodo|metodolog|procedure|experimental)/,
  /\b(result)/,
  /\b(discuss|discus)/,
  /\b(conclus)/,
  /\b(data|datos|code) (and \w+ )?(availab|access|sharing)|\bdisponibilidad de (los )?datos|\bavailability of data/,
  /\b(compet|conflict|conflicto|declaration of interest|intereses)/,
  /\b(generative|artificial intelligence|inteligencia artificial|ai use|use of ai|uso de ia|ai assisted)/,
  /\b(fund|financia)/,
  /\b(ethic|etic)/,
  /\b(author|autor)\w* (\w+ )?(contribu)|\bcontribuciones? de (los|las)|\bcredit\b/,
  /\b(acknowledg|agradec)/,
];
/** Whether a heading is the one asked for, in its words or in those another journal or language uses for it. */
export function sameHeading(asked: string, heading: string): boolean {
  const [a, b] = [plain(asked), plain(heading)];
  if (a === "" || b === "") return false;
  return ` ${b} `.includes(` ${a} `) || SAME.some((words) => words.test(a) && words.test(b));
}

const named = (kind: "figure" | "table") =>
  Object.keys(FLOATS).filter((name) => FLOATS[name] === kind);
/** The environments of each, by what a journal counts. */
export const COUNTED = { figures: named("figure"), tables: named("table") };
/** What is not the text a journal counts: its abstract, figures, tables and list of references. */
const NOT_TEXT = [
  "abstract",
  "keyword",
  "keywords",
  "thebibliography",
  "frontmatter",
  "highlights",
  ...COUNTED.figures,
  ...COUNTED.tables,
];

/** The commands whose words are a heading, not a sentence. */
export const HEADINGS = ["part", "chapter", "section", "subsection", "subsubsection", "paragraph"];

/** The same text with spaces in the place of these stretches. */
export const blankOut = (text: string, spans: readonly Span[]): string => {
  let out = text;
  for (const { from, to } of spans)
    out = out.slice(0, from) + out.slice(from, to).replace(/[^\n]/g, " ") + out.slice(to);
  return out;
};
/** The text as a journal counts it, in the same places. */
export function countedText(document: LatexDocument): string {
  const { visible } = document;
  const apart = [
    ...environmentsOf(visible, NOT_TEXT).map(({ start, end }) => ({ from: start, to: end })),
    ...argumentsOf(visible, [
      "title",
      "author",
      "date",
      "abstract",
      "thanks",
      "footnotetext",
      ...HEADINGS,
    ]),
  ];
  const { from, to } = bodyOf(visible);
  return proseOf(
    blankOut(visible, [{ from: 0, to: from }, { from: to, to: visible.length }, ...apart]),
  );
}

/** The style the bibliography is made with, as the text says it. */
export function styleOf(visible: string): string | undefined {
  const plainStyle = argumentsOf(visible, ["bibliographystyle"])[0];
  if (plainStyle !== undefined) return visible.slice(plainStyle.from, plainStyle.to).trim();
  const biblatex = /\\usepackage\s*\[([^\]]*)\]\s*\{biblatex\}/.exec(visible)?.[1];
  return biblatex === undefined
    ? undefined
    : (/(?:^|,)\s*(?:bib)?style\s*=\s*\{?([\w.-]+)/.exec(biblatex)?.[1] ?? "numeric");
}

export function checkRequirements(
  document: LatexDocument,
  rules: JournalRules,
): SubmissionFinding<RequirementKind>[] {
  const { visible } = document;
  const out: SubmissionFinding<RequirementKind>[] = [];
  const sections = sectionsOf(visible);
  const counted = countedText(document);
  const words = (part: string, span: Span | undefined, limit: number, text: string) => {
    if (span === undefined) {
      out.push(finding("words_unread", "unchecked", { part, limit }, { key: part }));
      return;
    }
    const count = countWords(text.slice(span.from, span.to));
    const over = count > limit;
    out.push(
      finding(
        over ? "words_over" : "words_within",
        over ? "look" : "there",
        { part, words: count, limit, over: count - limit },
        { key: part, ...(part === "text" ? {} : { passages: [headOf(document.text, span)] }) },
      ),
    );
  };
  if (rules.abstractWords !== undefined)
    words("abstract", abstractOf(visible), rules.abstractWords, proseOf(visible));
  if (rules.textWords !== undefined)
    words("text", { from: 0, to: visible.length }, rules.textWords, counted);

  for (const { name, words: limit } of rules.sections) {
    const abstract = /^(abstract|resumen)$/.test(plain(name)) ? abstractOf(visible) : undefined;
    const section: Span | undefined =
      abstract ?? sections.find(({ title }) => sameHeading(name, title));
    if (section === undefined) {
      out.push(finding("section_absent", "look", { name }, { key: plain(name) }));
      continue;
    }
    if (limit === undefined)
      out.push(
        finding(
          "section_there",
          "there",
          { name },
          { key: plain(name), passages: [titleSpan(section)] },
        ),
      );
    else words(name, section, limit, counted);
  }
  const many = (what: "figures" | "tables", limit: number | undefined) => {
    if (limit === undefined) return;
    const n = environmentsOf(visible, COUNTED[what]).length;
    out.push(
      finding(
        n > limit ? "count_over" : "count_within",
        n > limit ? "look" : "there",
        { what, n, limit },
        { key: what },
      ),
    );
  };
  many("figures", rules.figures);
  many("tables", rules.tables);

  const bold = argumentsOf(visible, ["textbf", "paragraph", "emph"]);
  for (const name of rules.statements) {
    const heading =
      sections.find(({ title }) => sameHeading(name, title)) ??
      bold.find(({ from, to }) => sameHeading(name, visible.slice(from, to)));
    const said = heading ?? phraseIn(proseOf(visible), name);
    out.push(
      said === undefined
        ? finding("statement_absent", "look", { name }, { key: plain(name) })
        : finding(
            "statement_there",
            "there",
            { name },
            { key: plain(name), passages: [titleSpan(said)] },
          ),
    );
  }

  if (rules.style !== undefined) {
    const style = styleOf(visible);
    const wanted = rules.style;
    if (style === undefined) out.push(finding("style_unread", "unchecked", { wanted }));
    else {
      const same = style.toLowerCase() === wanted.toLowerCase().replace(/\.(bst|bbx|csl)$/, "");
      out.push(
        finding(same ? "style_same" : "style_other", same ? "there" : "look", { style, wanted }),
      );
    }
  }
  if (rules.formats.length > 0) {
    const allowed = rules.formats.map((one) => one.toLowerCase().replace(/^\./, ""));
    const same = (extension: string) => extension.replace("jpeg", "jpg").replace(/^tif$/, "tiff");
    const files = argumentsOf(visible, ["includegraphics"]).map((span) => ({
      span,
      extension: /\.([A-Za-z]{2,4})\s*$/
        .exec(visible.slice(span.from, span.to))?.[1]
        ?.toLowerCase(),
    }));
    // A figure the application puts in has its format chosen at the build, and a name without one says nothing.
    const unread =
      files.filter(({ extension }) => extension === undefined).length +
      argumentsOf(visible, ["kqfigure"]).length;
    const read = files.filter(({ extension }) => extension !== undefined);
    const other = read.filter(
      ({ extension }) => !allowed.map(same).includes(same(extension as string)),
    );
    const wanted = allowed.join(", ");
    if (other.length > 0)
      out.push(
        finding(
          "format_other",
          "look",
          {
            n: other.length,
            wanted,
            found: [...new Set(other.map((one) => one.extension))].join(", "),
          },
          { passages: other.map((one) => one.span) },
        ),
      );
    else if (read.length > 0) out.push(finding("format_same", "there", { n: read.length, wanted }));
    if (unread > 0) out.push(finding("format_unread", "unchecked", { n: unread, wanted }));
  }
  return out;
}

const titleSpan = (at: Span | SectionSpan): Span =>
  "title" in at ? { from: at.at, to: at.from } : at;

/** The first words of a stretch: enough to know it and to go to it. */
function headOf(text: string, { from, to }: Span): Span {
  let start = from;
  while (start < to && /\s/.test(text[start] as string)) start++;
  const end = /[.?!](?=\s)/.exec(text.slice(start, to));
  return { from: start, to: end === null ? Math.min(to, start + 200) : start + end.index + 1 };
}

function phraseIn(prose: string, phrase: string): Span | undefined {
  const words = phrase
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const found = words[0] === "" ? null : new RegExp(words.join("\\s+"), "i").exec(prose);
  return found === null ? undefined : { from: found.index, to: found.index + found[0].length };
}
