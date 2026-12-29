import type { LatexName, LatexPiece, LatexWord } from "./latex-words";

/** One thing the list offers and what choosing it writes. */
export interface Offer {
  /** The command or the name, as it is written. */
  readonly key: string;
  /** What it is for, in words; what a symbol looks like goes before. */
  readonly hint: string;
  readonly piece?: boolean;
  /** What takes the place of what was typed, with its places to fill in (`‹1:words›`). */
  readonly body: string;
  readonly needs?: string;
}

/** Whose argument is being typed, for the ones LaTeX has names or files for. */
const ARGUMENT =
  /\\(begin|end|usepackage|RequirePackage|documentclass|ref|eqref|pageref|autoref|cref|Cref|includegraphics|input|include)\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)$/;
const COMMENT = /(^|[^\\])(\\\\)*%/;

export type ArgumentOf = "environment" | "end" | "package" | "class" | "label" | "picture" | "tex";
const OF: Readonly<Record<string, ArgumentOf>> = {
  begin: "environment",
  end: "end",
  usepackage: "package",
  RequirePackage: "package",
  documentclass: "class",
  includegraphics: "picture",
  input: "tex",
  include: "tex",
};

/** What is being typed between the braces of a command of LaTeX: what it takes, and what is typed of it. */
export function openArgument(before: string): { of: ArgumentOf; query: string } | undefined {
  const found = ARGUMENT.exec(before);
  if (found === null || COMMENT.test(before)) return undefined;
  const of = OF[found[1] ?? ""] ?? "label";
  const inside = found[2] ?? "";
  // Several packages, or several labels, in one command.
  const last =
    of === "package" || of === "label" ? inside.slice(inside.lastIndexOf(",") + 1) : inside;
  return { of, query: last.trimStart() };
}

/** The packages that a text loads. */
export const packagesIn = (text: string): ReadonlySet<string> =>
  new Set(
    [
      ...text.matchAll(
        /^[^%\n]*?\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{([^}]*)\}/gm,
      ),
    ].flatMap((found) => (found[1] ?? "").split(",").map((name) => name.trim())),
  );

/** What each one brings with it, so that it is not loaded twice. */
const BRINGS: Readonly<Record<string, readonly string[]>> = {
  mathtools: ["amsmath"],
  pgfplots: ["tikz", "graphicx", "xcolor"],
  tikz: ["graphicx", "xcolor"],
  algpseudocodex: ["algpseudocode"],
};

/** Whether a text has, by itself or by another, what a command needs. */
export const hasPackage = (loaded: ReadonlySet<string>, name: string): boolean =>
  loaded.has(name) || [...loaded].some((one) => BRINGS[one]?.includes(name));

/** Two packages that define the same: with the first loaded, what needs the second is not offered. */
const AGAINST: Readonly<Record<string, string>> = { subcaption: "subfig" };
const clashes = (loaded: ReadonlySet<string>, needs: string | undefined): boolean =>
  needs !== undefined && loaded.has(AGAINST[needs] ?? "");

/** The ones that change how every citation is written: their commands are offered only where they are. */
const WHOLE = new Set(["natbib", "biblatex"]);

const plain = (words: string): string =>
  words.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** A word of what it says begins with what was typed, from three letters on. */
const saysIt = (says: string, typed: string): boolean =>
  typed.length > 2 &&
  plain(says)
    .split(/[^\p{L}\p{N}]+/u)
    .some((word) => word.startsWith(plain(typed)));

/** Those whose name begins with what was typed, and after them those that say it: the one that is written whole goes first. */
function ranked<T>(
  all: readonly T[],
  typed: string,
  nameOf: (one: T) => string,
  saysOf: (one: T) => string,
): T[] {
  const low = typed.toLowerCase();
  const rank = (one: T): number => {
    const name = nameOf(one);
    if (typed !== "" && name === typed) return 0;
    if (name.startsWith(typed)) return 1;
    if (name.toLowerCase().startsWith(low)) return 2;
    return saysIt(saysOf(one), typed) ? 3 : 4;
  };
  return all
    .map((one) => ({ one, rank: rank(one) }))
    .filter((row) => row.rank < 4)
    .sort((a, b) => a.rank - b.rank)
    .map(({ one }) => one);
}

/** The commands that a text already uses, so that those of the person are offered too. */
export const commandsIn = (text: string): string[] => [
  ...new Set([...text.matchAll(/\\([A-Za-z]+)/g)].map((found) => found[1] as string)),
];

/** Commands of LaTeX that need no words here, and are whole when they are written: nothing longer takes their place. */
const PLAIN = new Set(
  (
    "par small large Large LARGE huge Huge tiny scriptsize footnotesize normalsize normalfont it bf rm sf tt sc em " +
    "itshape bfseries rmfamily sffamily ttfamily scshape upshape mdseries le ge ne S P L O o l i j dots ldots cdots vdots ddots " +
    "fi else if ifdefined newline linebreak pagebreak smallskip medskip bigskip hfill vfill hline and or not in to gets mid " +
    "sin cos tan log ln exp max min sup inf det dim arg deg quad qquad left right big Big bigg Bigg text mbox makebox fbox " +
    "protect relax let def gdef expandafter noexpand hbox vbox rule strut phantom vphantom hphantom label ref cite input"
  ).split(" "),
);
/** The name of a command: what is before its first brace, bracket or space. */
const commandName = (body: string): string => /^\\([A-Za-z]+)/.exec(body)?.[1] ?? "";

export interface Known {
  readonly pieces: readonly LatexPiece[];
  readonly commands: readonly LatexWord[];
  /** The text of the file, without what is being typed. */
  readonly text: string;
  say(words: LatexWord["says"]): string;
  /** What is said of a command that only the text has. */
  readonly own: string;
}

/** What the list offers for the letters typed after a backslash. */
export function commandOffers(typed: string, known: Known): Offer[] {
  const loaded = packagesIn(known.text);
  const usable = ({ needs }: LatexWord) =>
    (needs === undefined || !WHOLE.has(needs) || loaded.has(needs)) && !clashes(loaded, needs);
  const hintOf = ({ says, sign }: LatexWord) =>
    sign === undefined ? known.say(says) : `${sign}  ${known.say(says)}`;
  const needs = (one: LatexWord) => (one.needs === undefined ? {} : { needs: one.needs });
  const pieces = ranked(
    known.pieces.filter(usable),
    typed,
    ({ name }) => name,
    ({ says }) => known.say(says),
  ).map((one) => ({
    key: one.name,
    hint: hintOf(one),
    piece: true,
    body: one.body,
    ...needs(one),
  }));
  // With nothing typed there would be too many.
  if (typed === "") return pieces;
  const names = new Set(known.commands.map(({ body }) => commandName(body)));
  const own = [...new Set([...commandsIn(known.text), ...(PLAIN.has(typed) ? [typed] : [])])]
    .filter((name) => !names.has(name) && !name.startsWith("kq"))
    .map((name) => ({ name, hint: PLAIN.has(name) ? "" : known.own, body: `\\${name}` }));
  const commands = ranked(
    [
      ...known.commands.filter(usable).map((one) => ({
        name: commandName(one.body),
        hint: hintOf(one),
        body: one.body,
        ...needs(one),
      })),
      ...own,
    ],
    typed,
    ({ name }) => name,
    ({ hint }) => (hint === known.own ? "" : hint),
  ).map(({ name, ...one }) => ({ ...one, key: `\\${name}` }));
  // A command that is written whole is what the person means.
  const [first, ...rest] = commands;
  return first?.key === `\\${typed}` ? [first, ...pieces, ...rest] : [...pieces, ...commands];
}

/** The environments that are open at the end of a text, the innermost last. */
function openEnvironments(before: string): string[] {
  const open: string[] = [];
  const visible = before.replace(/(^|[^\\])%.*$/gm, "$1");
  for (const found of visible.matchAll(/\\(begin|end)\s*\{([^{}]+)\}/g)) {
    const name = found[2] as string;
    if (found[1] === "begin") open.push(name);
    else if (open.lastIndexOf(name) >= 0) open.length = open.lastIndexOf(name);
  }
  return open;
}
export const openEnvironment = (before: string): string | undefined =>
  openEnvironments(before).at(-1);

/** The names that go between braces: an environment is written whole, with its end. */
export function nameOffers(
  of: "environment" | "package" | "class",
  typed: string,
  names: readonly LatexName[],
  say: Known["say"],
  text = "",
): Offer[] {
  const loaded = packagesIn(text);
  return ranked(
    names.filter(({ needs }) => !clashes(loaded, needs)),
    typed,
    ({ name }) => name,
    ({ says }) => say(says),
  ).map(({ name, says, needs, args = "", inside = "‹1›" }) => ({
    key: name,
    hint: say(says),
    body: of === "environment" ? `${name}}${args}\n\t${inside}\n\\end{${name}}‹0›` : name,
    ...(needs === undefined ? {} : { needs }),
  }));
}

/**
 * The name between the braces of the end of the environment that begins at `begin`, when it was there already and its name is
 * being changed; `after` is what comes after that name. A new one leaves no end without its beginning.
 */
export function endOfRenamed(
  text: string,
  begin: number,
  after: number,
): { readonly offset: number; readonly length: number } | undefined {
  let depth = 0;
  const ends: { offset: number; length: number }[] = [];
  for (const found of text.slice(after).matchAll(/(?<!\\)%.*$|\\(begin|end)\s*\{([^{}]+)\}/gm)) {
    if (found[1] === undefined) continue;
    if (found[1] === "begin") depth++;
    else if (depth > 0) depth--;
    else {
      const { length } = found[2] as string;
      ends.push({ offset: after + found.index + found[0].length - 1 - length, length });
    }
  }
  return ends.length > openEnvironments(text.slice(0, begin)).length ? ends[0] : undefined;
}

/** A body as the editor takes it: its places are fields, and the rest is written as it is. */
export const toSnippet = (body: string): string =>
  body
    .split(/(‹\d(?::[^›]*)?›)/)
    .map((part) => {
      const place = /^‹(\d)(?::([^›]*))?›$/.exec(part);
      const kept = (words: string) => words.replace(/[\\$}]/g, "\\$&");
      if (place === null) return kept(part);
      return place[2] === undefined ? `$${place[1]}` : `\${${place[1]}:${kept(place[2])}}`;
    })
    .join("");

/** The kinds of document that have theorems of their own. */
const WITH_THEOREMS = /\\documentclass\s*(?:\[[^\]]*\]\s*)?\{(?:beamer|llncs|acmart)\}/;

/** The lines that the preamble lacks for a package, "" when it has them. */
export function preambleFor(needs: string, body: string, text: string): string {
  const lines = hasPackage(packagesIn(text), needs) ? [] : [`\\usepackage{${needs}}`];
  if (
    body.includes("\\end{theorem}") &&
    !/\\(?:newtheorem\*?|declaretheorem\s*(?:\[[^\]]*\])?)\s*\{theorem\}/.test(text) &&
    !WITH_THEOREMS.test(text)
  ) {
    const line = "\\newtheorem{theorem}{Theorem}";
    // Another file of the preamble may have it, and LaTeX does not take it twice.
    const others = /\\(?:input|include|subfile|import)\b/.test(
      text.split("\\begin{document}")[0] ?? "",
    );
    lines.push(others ? `\\ifdefined\\theorem\\else${line}\\fi` : line);
  }
  return lines.map((line) => `\n${line}`).join("");
}

/** Where the line of a package goes: at `usual`, but hyperref before cleveref, which refuses the other order. */
export function packagePlace(needs: string, text: string, usual: number): number {
  if (needs !== "hyperref") return usual;
  const line =
    /^[^%\n]*\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{[^}]*\bcleveref\b/m.exec(text);
  // The line that is added begins with a line break: it goes at the end of the one before.
  return line === null || line.index === 0 ? usual : Math.min(usual, line.index - 1);
}
