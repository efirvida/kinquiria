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
  subfig: ["subcaption"],
  pgfplots: ["tikz", "graphicx", "xcolor"],
  tikz: ["graphicx", "xcolor"],
  algpseudocodex: ["algpseudocode"],
};

/** Whether a text has, by itself or by another, what a command needs. */
export const hasPackage = (loaded: ReadonlySet<string>, name: string): boolean =>
  loaded.has(name) || [...loaded].some((one) => BRINGS[one]?.includes(name));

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
  ...new Set([...text.matchAll(/\\([A-Za-z]{2,})/g)].map((found) => found[1] as string)),
];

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
    needs === undefined || !WHOLE.has(needs) || loaded.has(needs);
  const hintOf = ({ says, sign }: LatexWord) =>
    sign === undefined ? known.say(says) : `${sign}  ${known.say(says)}`;
  const needs = (one: LatexWord) => (one.needs === undefined ? {} : { needs: one.needs });
  const pieces = ranked(
    known.pieces,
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
  const own = commandsIn(known.text)
    .filter((name) => !names.has(name) && !name.startsWith("kq"))
    .map((name) => ({ name, hint: known.own, body: `\\${name}` }));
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

/** The environment that is open at the end of a text, the innermost. */
export function openEnvironment(before: string): string | undefined {
  const open: string[] = [];
  const visible = before.replace(/(^|[^\\])%.*$/gm, "$1");
  for (const found of visible.matchAll(/\\(begin|end)\s*\{([^{}]+)\}/g)) {
    const name = found[2] as string;
    if (found[1] === "begin") open.push(name);
    else if (open.lastIndexOf(name) >= 0) open.length = open.lastIndexOf(name);
  }
  return open.at(-1);
}

/** The names that go between braces: an environment is written whole, with its end. */
export function nameOffers(
  of: "environment" | "package" | "class",
  typed: string,
  names: readonly LatexName[],
  say: Known["say"],
): Offer[] {
  return ranked(
    names,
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
    !/\\newtheorem\*?\s*\{theorem\}/.test(text) &&
    !WITH_THEOREMS.test(text)
  )
    lines.push("\\newtheorem{theorem}{Theorem}");
  return lines.map((line) => `\n${line}`).join("");
}
