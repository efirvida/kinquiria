/**
 * Slides or a poster begun from a manuscript: a LaTeX file of its own, with the title, and for each section the sentences
 * that give a number of the project, its figures and its tables. What it takes keeps its macros, so a number, a figure and
 * a citation are still tied to where they come from (ADR-0098). It is a beginning for the person to shorten. No I/O.
 */
import {
  argumentsOf,
  bodyOf,
  bracedAt,
  environmentsOf,
  type LatexDocument,
  maskHidden,
  type SectionSpan,
  scanLatex,
  sectionsOf,
  withoutComments,
} from "@kinquiria/formats";
import { sentencesOf } from "./voice.js";

export type TalkKind = "slides" | "poster";
export interface Talk {
  readonly tex: string;
  readonly sections: number;
  readonly figures: number;
  readonly tables: number;
  /** Sentences that give a number of the project. */
  readonly results: number;
}

/** Sentences of one slide: more are not read while somebody speaks. */
const ON_A_SLIDE = 3;
/** Of a section that gives no number: how its first paragraphs begin. */
const OPENINGS = 3;
/** Packages of the page of an article, or that Beamer has its own of. */
const OF_THE_PAGE = new Set(
  "geometry hyperref xcolor color fullpage a4wide titlesec titletoc tocloft fancyhdr lineno setspace authblk parskip enumitem multicol indentfirst abstract endfloat placeins float flafter lastpage changepage pdflscape lscape".split(
    " ",
  ),
);
const KEPT_COMMANDS =
  /\\(usepackage|newcommand|renewcommand|providecommand|DeclareMathOperator|DeclareRobustCommand|DeclareSIUnit|DeclarePairedDelimiter|sisetup|graphicspath|addbibresource|usetikzlibrary|pgfplotsset|input)(?![A-Za-z@])\*?/g;
/** What a document redefines for its pages and headings, which are not these. */
const OF_THE_DOCUMENT = /^\\(?:the|baseline|headrule|footrule|section|familydefault|\w*name$)/;
/** Sections that nobody shows. */
const NOT_SHOWN =
  /acknowledg|agradecim|funding|financ|conflict|competing|declaration|availability|disponibilidad|contribution|contribuci|supplement|suplement|^references$|^referencias$|bibliograf|bibliograph/i;

/** From a command to the end of its arguments. */
function withArguments(visible: string, from: number): number {
  let end = from;
  for (;;) {
    const gap = /^\s*/.exec(visible.slice(end))?.[0].length ?? 0;
    const at = end + gap;
    if (visible[at] === "[") {
      const close = visible.indexOf("]", at);
      if (close === -1) return end;
      end = close + 1;
    } else if (visible[at] === "{") {
      const span = bracedAt(visible, at);
      if (span === undefined) return end;
      end = span.to + 1;
    } else {
      const name = /^\\[A-Za-z@]+/.exec(visible.slice(at));
      // The name of what is defined may come without braces: \newcommand\mean{…}.
      if (name === null || end !== from) return end;
      end = at + name[0].length;
    }
  }
}

/** What the sentences and the figures need of the preamble, and the options of the colours. */
function preambleOf(text: string, visible: string): { lines: string[]; colours: string } {
  const lines: string[] = [];
  let colours = "";
  let read = 0;
  for (const match of visible.matchAll(KEPT_COMMANDS)) {
    if (match.index < read) continue; // Inside another definition.
    const from = match.index + match[0].length;
    const end = withArguments(visible, from);
    read = end;
    const whole = text.slice(match.index, end);
    if (match[1] === "usepackage") {
      const parts = /^(\\usepackage\s*(?:\[([\s\S]*?)\]\s*)?)\{([^{}]*)\}/.exec(whole);
      if (parts === null) continue;
      const names = (parts[3] ?? "").split(",").map((name) => name.trim());
      if (names.includes("xcolor")) colours = (parts[2] ?? "").trim();
      const kept = names.filter((name) => name !== "" && !OF_THE_PAGE.has(name));
      if (kept.length > 0) lines.push(`${parts[1]}{${kept.join(",")}}`);
    } else if (match[1] === "renewcommand") {
      if (!OF_THE_DOCUMENT.test(/\\[A-Za-z@]+/.exec(whole.slice(match[0].length))?.[0] ?? ""))
        lines.push(whole);
    } else lines.push(whole);
  }
  return { lines, colours };
}

/** Without what a person who listens is not given: its label, its notes. */
function spoken(text: string): string {
  let out = text;
  for (const command of ["label", "footnote", "thanks", "corref", "fnref", "todo"])
    for (const { at, to } of argumentsOf(out, [command]).reverse())
      out = out.slice(0, at).replace(/\n[ \t]*$/, " ") + out.slice(to + 1);
  return out.replace(/[ \t]*\n[ \t]*/g, "\n").trim();
}

const REFERENCE = /\\(?:eq|page|auto|name|v|c|C|sub)?ref\*?\s*\{([^{}]*)\}/g;
/** The sentence without the "(see Eq. 3)" of what is not in these slides. */
const withoutAbsent = (sentence: string, has: ReadonlySet<string>): string =>
  sentence.replace(/[ ~]*\((?:[^()]|\\\(|\\\))*\)/g, (aside) =>
    [...aside.matchAll(REFERENCE)].some(([, name = ""]) => !has.has(name)) ? "" : aside,
  );
const givesNumber = (sentence: string) => sentence.includes("\\kqvalue");

interface Float {
  readonly kind: "figure" | "table";
  readonly start: number;
  readonly end: number;
  readonly inside: string;
}
const FLOATS: Readonly<Record<string, Float["kind"]>> = {
  figure: "figure",
  sidewaysfigure: "figure",
  wrapfigure: "figure",
  table: "table",
  sidewaystable: "table",
  wraptable: "table",
};
function floatsOf(text: string, visible: string): Float[] {
  return environmentsOf(visible, Object.keys(FLOATS)).map(({ name, start, end, from, to }) => {
    const options = /^(?:\s*\[[^\]]*\]|\s*\{[^{}]*\})*/.exec(visible.slice(from, to))?.[0] ?? "";
    return {
      kind: FLOATS[name] ?? "figure",
      start,
      end,
      inside: text.slice(from + options.length, to).trim(),
    };
  });
}

/** Pictures and tables as large as their place, and never larger. */
function fitted(inside: string, high: number | undefined): string {
  const pictures = [...inside.matchAll(/\\(?:kqfigure|includegraphics)(?![A-Za-z@])/g)].length;
  const height =
    high === undefined
      ? ""
      : `,height=${(high / Math.ceil(pictures / 2 || 1)).toFixed(2)}\\textheight`;
  const sized = inside.replace(
    /\\(kqfigure|includegraphics)\*?\s*(?:\[[^\]]*\])?\s*\{/g,
    (_, command: string) => `\\${command}[width=\\linewidth${height},keepaspectratio]{`,
  );
  return sized
    .replace(/\\kqtable\s*\{[^{}]*\}/g, (table) => `\\fitted{${table}}`)
    .replace(
      /\\begin\s*\{(tabular\*?|tabularx)\}[\s\S]*?\\end\s*\{\1\}/g,
      (table) => `\\fitted{${table}}`,
    );
}

const DISPLAYED =
  /\\begin\s*\{(equation|align|gather|multline|eqnarray|flalign|alignat|displaymath)(\*?)\}[\s\S]*?\\end\s*\{\1\2\}|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$/g;

/** Whether what a sentence opens it closes: one that was cut in the middle would stop the build. */
function isWhole(sentence: string): boolean {
  const bare = sentence.replace(/\\[\\{}$]/g, "");
  const count = (what: RegExp) => [...bare.matchAll(what)].length;
  return (
    count(/\{/g) === count(/\}/g) &&
    count(/\$/g) % 2 === 0 &&
    count(/\\begin\b/g) === count(/\\end\b/g)
  );
}

/** The sentences of a section that are shown. */
function pointsOf(
  text: string,
  section: SectionSpan,
  floats: readonly Float[],
  has: ReadonlySet<string>,
): string[] {
  let own = text.slice(section.from, section.to);
  for (const { start, end } of [...floats].reverse())
    own = `${own.slice(0, start - section.from)}\n\n${own.slice(end - section.from)}`;
  // A heading inside it, an item and a list are where a paragraph ends.
  for (const { at, to } of argumentsOf(own, [
    "subsection",
    "subsubsection",
    "paragraph",
    "section",
  ]).reverse())
    own = `${own.slice(0, at)}\n\n${own.slice(to + 1)}`;
  own = own
    .replace(
      /\\begin\s*\{(verbatim|lstlisting|minted|algorithm|longtable)\*?\}[\s\S]*?\\end\s*\{\1\*?\}/g,
      "\n\n",
    )
    .replace(
      /\\(?:begin|end)\s*\{(?:itemize|enumerate|description|quote|quotation)\}(?:\[[^\]]*\])?/g,
      "\n\n",
    )
    .replace(
      /\\(?:bibliographystyle|bibliography|nocite)\s*\{[^{}]*\}|\\printbibliography(?:\s*\[[^\]]*\])?/g,
      "\n\n",
    )
    .replace(/\\item(?![A-Za-z])\s*(?:\[[^\]]*\])?/g, "\n\n")
    .replace(
      /\\(?:clearpage|newpage|noindent|medskip|bigskip|smallskip|maketitle|FloatBarrier)(?![A-Za-z])/g,
      "",
    );
  // A formula on lines of its own is part of the sentence that brings it in, whatever stops and empty lines it has.
  const formulas: string[] = [];
  own = spoken(own).replace(DISPLAYED, (formula) => {
    formulas.push(formula.replace(/\n\s*\n/g, "\n"));
    const ends = /[.!?]\s*(?:\\end\s*\{[^{}]*\}|\\\]|\$\$)$/.test(formula);
    return `\uE000${formulas.length - 1}\uE000${ends ? "\n\n" : ""}`;
  });
  const paragraphs = own
    // "where M is the mass": what an empty line after a formula cut from its sentence.
    .replace(/(\uE000)\s*\n\s*\n\s*(?=\p{Ll})/gu, "$1 ")
    .split(/\n\s*\n/)
    .map((paragraph) =>
      sentencesOf(paragraph.trim()).map((sentence) =>
        sentence.replace(/\uE000(\d+)\uE000/g, (_, at: string) => formulas[Number(at)] ?? ""),
      ),
    )
    .map((sentences) => sentences.filter(isWhole))
    .filter(([first = ""]) => /[\p{L}\p{N}]{3}/u.test(first));
  const results = paragraphs.flat().filter(givesNumber);
  const shown =
    results.length > 0 ? results : paragraphs.slice(0, OPENINGS).flatMap(([first]) => first ?? []);
  return shown.map((sentence) => withoutAbsent(sentence, has).replace(/[ \t]*\n[ \t]*/g, " "));
}

const listOf = (points: readonly string[]): string[] =>
  points.length === 0
    ? []
    : ["\\begin{itemize}", ...points.map((point) => `  \\item ${point}`), "\\end{itemize}"];

/** `undefined`: the manuscript has no section with anything to show. */
export function talkOf(
  document: Pick<LatexDocument, "text">,
  {
    kind,
    name,
  }: {
    readonly kind: TalkKind /** Of the manuscript, for the first line. */;
    readonly name: string;
  },
): Talk | undefined {
  const text = withoutComments(document.text);
  const visible = maskHidden(text);
  const body = bodyOf(visible);
  const sections = sectionsOf(visible).filter(({ level }) => level > 0 && level < 5);
  const top = Math.min(...sections.map(({ level }) => level));
  const appendix = /\\appendix(?![A-Za-z])/.exec(visible)?.index ?? Number.POSITIVE_INFINITY;
  const floats = floatsOf(text, visible);
  const chosen = sections
    .filter(({ level, title, at }) => level === top && at < appendix && !NOT_SHOWN.test(title))
    .map((section) => ({
      section,
      floats: floats.filter(({ start }) => start >= section.from && start < section.to),
    }));
  const has = new Set(
    chosen.flatMap(({ floats: own }) =>
      own.flatMap(({ inside }) =>
        argumentsOf(inside, ["label"]).map(({ from, to }) => inside.slice(from, to).trim()),
      ),
    ),
  );
  const shown = chosen
    .map(({ section, floats: own }) => ({
      title: spoken(
        text.slice(section.from - 1 - lengthOfTitle(visible, section), section.from - 1),
      ),
      floats: own,
      points: pointsOf(text, section, own, has),
    }))
    .filter(({ floats: own, points }) => own.length + points.length > 0);
  if (shown.length === 0) return undefined;

  const slides = kind === "slides";
  const front = (command: string, between: string) =>
    argumentsOf(visible, [command])
      .map(({ from, to }) => spoken(text.slice(from, to)))
      .filter((one) => one !== "")
      .join(between);
  const { lines, colours } = preambleOf(text.slice(0, body.from), visible.slice(0, body.from));
  const engine = /^%\s*!\s*TEX\s+(?:TS-)?program\b.*$/im.exec(text)?.[0];
  const content = shown.flatMap((one) => (slides ? framesOf(one) : columnOf(one)));
  const cites = /\\(?:[A-Za-z]*cite[A-Za-z]*|kqcite)\s*[[{*]/.test(content.join("\n"));
  const works = cites ? worksOf(text, visible) : [];
  const title = front("title", " ");
  const authors = front("author", " \\and ");
  const places = front("affil", " \\\\ ") || front("institute", " \\\\ ");
  const tex = [
    ...(engine === undefined ? [] : [engine]),
    `% ${slides ? "Slides" : "Poster"} begun from ${name}. The numbers, figures and citations are those of the project.`,
    ...(slides
      ? [`\\documentclass[aspectratio=169${colours === "" ? "" : `,xcolor={${colours}}`}]{beamer}`]
      : [
          "% The page is A3. Print it at 283 % for an A0.",
          "\\documentclass[11pt]{article}",
          "\\usepackage[a3paper,margin=15mm]{geometry}",
          `\\usepackage${colours === "" ? "" : `[${colours}]`}{xcolor}`,
          "\\usepackage{multicol}",
        ]),
    ...(lines.some((line) => /\{[^{}]*\bgraphicx\b[^{}]*\}$/.test(line))
      ? []
      : ["\\usepackage{graphicx}"]),
    ...lines,
    "",
    "% A table no wider than its place.",
    "\\newsavebox{\\fittedbox}",
    "\\newcommand{\\fitted}[1]{\\sbox{\\fittedbox}{#1}\\ifdim\\wd\\fittedbox>\\linewidth\\resizebox{\\linewidth}{!}{\\usebox{\\fittedbox}}\\else\\usebox{\\fittedbox}\\fi}",
    ...(slides
      ? [
          "\\setbeamertemplate{navigation symbols}{}",
          "\\setbeamertemplate{footline}[frame number]",
          "\\setbeamertemplate{caption}[numbered]",
          "\\setbeamerfont{caption}{size=\\scriptsize}",
        ]
      : [
          "\\setlength{\\columnsep}{12mm}",
          "\\setlength{\\parindent}{0pt}",
          "\\pagestyle{empty}",
          "\\makeatletter",
          "\\newenvironment{inplace}[1]{\\par\\medskip\\begin{minipage}{\\linewidth}\\centering\\def\\@captype{#1}}{\\end{minipage}\\par\\medskip}",
          "\\makeatother",
        ]),
    "",
    ...(slides
      ? [
          `\\title{${title || name}}`,
          `\\author{${authors}}`,
          ...(places === "" ? [] : [`\\institute{${places}}`]),
          `\\date{${front("date", " ")}}`,
        ]
      : []),
    "",
    "\\begin{document}",
    "",
    ...(slides
      ? ["\\begin{frame}", "  \\titlepage", "\\end{frame}", ""]
      : [
          "\\begin{center}",
          `  {\\Huge\\bfseries ${title || name}\\par}`,
          ...(authors === ""
            ? []
            : [`  \\bigskip{\\Large ${authors.replaceAll(" \\and ", ", ")}\\par}`]),
          ...(places === "" ? [] : [`  \\medskip{\\large ${places}\\par}`]),
          "\\end{center}",
          "\\bigskip",
          "\\begin{multicols}{3}",
          "\\raggedcolumns",
          "",
        ]),
    ...content,
    ...(works.length === 0
      ? []
      : slides
        ? [
            "\\begin{frame}[allowframebreaks]",
            ...works.map((line) => `  ${line}`),
            "\\end{frame}",
            "",
          ]
        : ["{\\footnotesize", ...works, "}", ""]),
    ...(slides ? [] : ["\\end{multicols}", ""]),
    "\\end{document}",
    "",
  ].join("\n");
  const all = shown.flatMap(({ floats: own }) => own);
  return {
    tex,
    sections: shown.length,
    figures: all.filter((float) => float.kind === "figure").length,
    tables: all.filter((float) => float.kind === "table").length,
    results: shown.flatMap(({ points }) => points).filter(givesNumber).length,
  };
}

/** How long the title of a section is as it is written, which the text of the document keeps and `title` does not. */
function lengthOfTitle(visible: string, { at, from }: SectionSpan): number {
  const [title] = argumentsOf(visible.slice(at, from), [
    "part",
    "chapter",
    "section",
    "subsection",
    "subsubsection",
  ]);
  return title === undefined ? 0 : title.to - title.from;
}

interface Shown {
  readonly title: string;
  readonly floats: readonly Float[];
  readonly points: readonly string[];
}
const frame = (title: string, lines: readonly string[]): string[] => [
  `\\begin{frame}{${title}}`,
  ...lines.map((line) => `  ${line}`),
  "\\end{frame}",
  "",
];
function framesOf({ title, floats, points }: Shown): string[] {
  const frames: string[] = [];
  for (let at = 0; at < points.length; at += ON_A_SLIDE)
    frames.push(...frame(title, listOf(points.slice(at, at + ON_A_SLIDE))));
  for (const { kind, inside } of floats)
    frames.push(
      ...frame(title, [`\\begin{${kind}}`, ...fitted(inside, 0.6).split("\n"), `\\end{${kind}}`]),
    );
  return frames;
}
const columnOf = ({ title, floats, points }: Shown): string[] => [
  `\\section*{${title}}`,
  ...listOf(points),
  ...floats.flatMap(({ kind, inside }) => [
    `\\begin{inplace}{${kind}}`,
    fitted(inside, undefined),
    "\\end{inplace}",
  ]),
  "",
];

/** The commands that print the works cited, as the manuscript has them. */
function worksOf(text: string, visible: string): string[] {
  const style = /\\bibliographystyle\s*\{[^{}]*\}/.exec(visible)?.[0];
  const print = /\\printbibliography(?:\s*\[[^\]]*\])?/.exec(visible)?.[0];
  if (print !== undefined) return [print];
  const lists = scanLatex(text)
    .bibliographies.map(({ start, end }) => text.slice(start, end))
    .filter((command) => command.startsWith("\\bibliography"));
  return lists.length === 0 ? [] : [...(style === undefined ? [] : [style]), ...lists];
}
