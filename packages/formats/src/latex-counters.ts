/**
 * The numbers LaTeX gives to the sections, figures and tables of a document made of several files, counted in the order they
 * are read. The defaults of the classes are followed (a figure is counted inside its chapter when there are chapters), and
 * what the document, its packages and its class change with `\numberwithin` and the like. A class that prints them in another
 * way is not known here.
 */
import { maskDefinitions } from "./latex-definitions.js";
import { maskHidden } from "./latex-macros.js";

/** From here on the chapters have no number, have one, are letters from A, or are numbers again. */
export type Turn = "unnumbered" | "numbered" | "letters" | "digits";

const TURNS: readonly (readonly [Turn, RegExp])[] = [
  ["unnumbered", /\\(?:frontmatter|backmatter)(?![A-Za-z@])/g],
  ["numbered", /\\mainmatter(?![A-Za-z@])/g],
  // `appendices` is of the package appendix; the ones in Portuguese are of abntex2, and each of them begins again at A.
  [
    "letters",
    /\\(?:appendix|apendices|anexos)(?![A-Za-z@])|\\begin\s*\{(?:appendix|appendices|apendicesenv|anexosenv)\}/g,
  ],
  ["digits", /\\end\s*\{(?:appendix|appendices|apendicesenv|anexosenv)\}/g],
];

/** Where the numbering of the chapters changes, in order, by line (from 1). */
export function turnsOf(text: string): { readonly turn: Turn; readonly line: number }[] {
  // What a definition or the preamble names is not done there.
  const seen = maskDefinitions(maskHidden(text)).replace(
    /\\let\s*\\[A-Za-z@]+\s*=?\s*\\[A-Za-z@]+/g,
    (all) => all.replace(/[^\n]/g, " "),
  );
  const begins = /\\begin\s*\{document\}/.exec(seen)?.index ?? 0;
  const visible = seen.slice(0, begins).replace(/[^\n]/g, " ") + seen.slice(begins);
  return TURNS.flatMap(([turn, expression]) =>
    [...visible.matchAll(expression)].map(({ index }) => ({ turn, at: index })),
  )
    .sort((a, b) => a.at - b.at)
    .map(({ turn, at }) => ({ turn, line: visible.slice(0, at).split("\n").length }));
}

const CHAPTER = 1;
const LEVEL_OF: Readonly<Record<string, number>> = {
  chapter: CHAPTER,
  section: 2,
  subsection: 3,
  subsubsection: 4,
};
type Counted = "figure" | "table";
const isCounted = (name: string | undefined): name is Counted =>
  name === "figure" || name === "table";

const letterOf = (count: number): string =>
  String.fromCharCode(64 + Math.min(Math.max(count, 1), 26));

const romanOf = (count: number): string =>
  "I"
    .repeat(count)
    .replace(/I{10}/g, "X")
    .replace(/I{9}/, "IX")
    .replace(/I{5}/, "V")
    .replace(/VI{4}/, "IX")
    .replace(/I{4}/, "IV")
    .replace(/X{5}/, "L")
    .replace(/X{4}/, "XL");

export class LatexCounters {
  /** The articles of the IEEE: `I`, `I-A`, `I-A1`, and their tables `I`. */
  #ieee = false;
  /** By level, from the chapter. */
  readonly #heads = [0, 0, 0, 0, 0];
  readonly #floats = { figure: 0, table: 0 };
  readonly #within: Record<Counted, number | undefined> = { figure: CHAPTER, table: CHAPTER };
  #chapters = false;
  #unnumbered = false;
  #letters = false;
  /** The number of the last chapter or section before the appendices, for what comes after them. */
  #before = 0;

  /** What a file, a package or a class says of how figures and tables are counted. */
  read(text: string): void {
    const visible = maskHidden(text);
    if (/\\(?:documentclass|LoadClass)\s*(?:\[[^\]]*\])?\s*\{(?:[^{}]*\/)?IEEEtran\}/.test(visible))
      this.#ieee = true;
    // The class for Brazilian theses counts them through the whole document.
    if (/\\(?:documentclass|LoadClass)\s*(?:\[[^\]]*\])?\s*\{abntex2\}/.test(visible))
      this.#within.figure = this.#within.table = undefined;
    for (const [, command, one, other = ""] of visible.matchAll(
      /\\(numberwithin|counterwithin|counterwithout)\*?\s*(?:\[[^\]]*\])?\s*\{(\w+)\}\s*\{(\w+)\}/g,
    ))
      if (isCounted(one))
        this.#within[one] = command === "counterwithout" ? undefined : LEVEL_OF[other];
  }

  turn(turn: Turn): void {
    if (turn === "unnumbered" || turn === "numbered") {
      this.#unnumbered = turn === "unnumbered";
      return;
    }
    const top = this.#top();
    if (turn === "letters") {
      // After the back matter too: who writes `\appendix` there wants its letters.
      this.#unnumbered = false;
      if (!this.#letters) this.#before = this.#heads[top] ?? 0;
      this.#heads.fill(0);
    } else if (this.#letters) {
      this.#heads.fill(0);
      this.#heads[top] = this.#before;
    }
    this.#letters = turn === "letters";
  }

  /** The number of a title that has one, by its level (0 is a part, which has none here). */
  heading(level: number): string | undefined {
    if (level === 0) return undefined;
    if (level === CHAPTER) {
      if (this.#unnumbered) return undefined;
      this.#chapters = true;
    }
    this.#heads[level] = (this.#heads[level] ?? 0) + 1;
    this.#heads.fill(0, level + 1);
    for (const kind of ["figure", "table"] as const)
      if ((this.#within[kind] ?? 0) >= level) this.#floats[kind] = 0;
    return this.#numberTo(level);
  }

  /** The number of the next figure or table with a caption. */
  float(kind: Counted): string {
    const count = ++this.#floats[kind];
    const within = this.#within[kind];
    // Before the first chapter, and in a document that has none, there is nothing to put before it.
    return within === undefined || within < this.#top() || this.#heads[within] === 0
      ? this.#ieee && kind === "table"
        ? romanOf(count)
        : String(count)
      : `${this.#numberTo(within)}.${count}`;
  }

  /** A document without chapters begins at its sections. */
  #top(): number {
    return this.#chapters ? CHAPTER : CHAPTER + 1;
  }

  #numberTo(level: number): string {
    if (this.#ieee && !this.#chapters) {
      const [, , section = 0, sub = 0, third = 0] = this.#heads;
      const first = this.#letters ? letterOf(section) : romanOf(section);
      const second = level > 2 ? `-${letterOf(sub)}` : "";
      return `${first}${second}${level > 3 ? third : ""}`;
    }
    return this.#heads
      .slice(Math.min(this.#top(), level), level + 1)
      .map((count, index) => (index === 0 && this.#letters ? letterOf(count) : String(count)))
      .join(".");
  }
}
