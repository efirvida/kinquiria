/** A set of rules or a checklist as a file, to give to somebody else: what the person wrote, with where it is from. */
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { sizesAsText, sizesIn } from "../../../ui/figure-sizes.ts";
import { isBare } from "../../../viewers/manuscript/suggestion.ts";

export type Rules = Methods["submission.rules.save"]["params"];
export type List = Methods["submission.list.save"]["params"];
export type Given =
  | { readonly kind: "rules"; readonly rules: Rules }
  | { readonly kind: "list"; readonly list: List };

const NO_SIZES = sizesAsText(undefined);
const KINDS = { rules: "journal-rules", list: "checklist" } as const;

/** The file of a set of rules or of a checklist: the fields that say when the application got it are not in it. */
export function fileOf(given: Given): string {
  const {
    id: _id,
    addedAt: _at,
    ...kept
  } = (given.kind === "rules" ? given.rules : given.list) as (Rules | List) & {
    id?: string;
    addedAt?: string;
  };
  return `${JSON.stringify({ kind: KINDS[given.kind], ...kept }, null, 2)}\n`;
}

/** What a file holds; `undefined` when it is neither rules nor a checklist, or does not say where it is from and when. */
export function givenIn(text: string): Given | undefined {
  let read: Record<string, unknown>;
  try {
    read = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  if (typeof read !== "object" || read === null) return undefined;
  const words = (name: string): string | undefined => {
    const value = read[name];
    return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
  };
  const amount = (name: string): number | undefined => {
    const value = read[name];
    return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
  };
  const lines = (name: string): string[] => {
    const value = read[name];
    return Array.isArray(value)
      ? value.filter((one): one is string => typeof one === "string" && one.trim() !== "")
      : [];
  };
  const [name, source, takenOn] = [words("name"), words("source"), words("takenOn")];
  if (name === undefined || source === undefined || takenOn === undefined) return undefined;
  if (!/^\d{4}-\d\d-\d\d$/.test(takenOn)) return undefined;
  const said = given({ version: words("version") });
  if (read.kind === KINDS.list) {
    const items = lines("items");
    if (items.length === 0) return undefined;
    return {
      kind: "list",
      list: {
        name,
        source,
        takenOn,
        items,
        ...said,
        ...given({ doesNotCover: words("doesNotCover") }),
      },
    };
  }
  if (read.kind !== KINDS.rules) return undefined;
  const sections = (Array.isArray(read.sections) ? read.sections : []).flatMap(
    (one: { name?: unknown; words?: unknown } | null) =>
      typeof one?.name === "string" && one.name.trim() !== ""
        ? [
            {
              name: one.name,
              ...(Number.isInteger(one.words) ? { words: one.words as number } : {}),
            },
          ]
        : [],
  );
  return {
    kind: "rules",
    rules: {
      name,
      source,
      takenOn,
      sections,
      statements: lines("statements"),
      formats: lines("formats"),
      ...said,
      ...given({
        abstractWords: amount("abstractWords"),
        textWords: amount("textWords"),
        figures: amount("figures"),
        tables: amount("tables"),
        style: words("style"),
        figureSizes: sizesIn({ ...NO_SIZES, ...(read.figureSizes as object | undefined) }),
      }),
    },
  };
}

/** Only the fields that have something in them. */
export function given<T extends object>(fields: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as never;
}

/** One name on each line of a field, without the empty ones. */
export const linesOf = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

/** "Introduction: 500" is a section with the most words it may have; "Introduction" is a section. */
export const sectionsIn = (text: string): Rules["sections"][number][] =>
  linesOf(text).map((line) => {
    const limited = /^(.*\S)\s*:\s*(\d+)$/.exec(line);
    return limited === null
      ? { name: line }
      : { name: limited[1] as string, words: Number(limited[2]) };
  });
export const sectionsAsText = (sections: Rules["sections"]): string =>
  sections.map(({ name, words }) => (words === undefined ? name : `${name}: ${words}`)).join("\n");

/** A sentence of the manuscript that a person can point at, as it is written in its file. */
export interface Pointed {
  readonly quote: string;
  readonly path: string;
  readonly line: number;
}
/** The sentences of a LaTeX file: what is between its blank lines and commands, cut where a sentence ends. */
export function sentencesIn(path: string, text: string): Pointed[] {
  const found: Pointed[] = [];
  let block: { from: number; line: number } | undefined;
  let at = 0;
  const close = (to: number) => {
    if (block === undefined) return;
    let { from, line } = block;
    const part = text.slice(from, to).trimEnd();
    for (const piece of part.split(/(?<=[.!?])(?=\s+\S)/)) {
      const lead = piece.length - piece.trimStart().length;
      line += piece.slice(0, lead).split("\n").length - 1;
      const quote = piece.slice(lead);
      if (/\p{L}{2}/u.test(quote)) found.push({ quote, path, line });
      line += quote.split("\n").length - 1;
      from += piece.length;
    }
    block = undefined;
  };
  text.split("\n").forEach((line, index) => {
    // Commands that stand on a line of their own are no words of the person.
    if (isBare(line)) close(at);
    else {
      block ??= { from: at, line: index + 1 };
      // A comment at the end of a line is no part of the sentence, and a quote is one piece of the file.
      const comment = line.search(/(?<!\\)%/);
      if (comment >= 0) close(at + comment);
    }
    at += line.length + 1;
  });
  close(text.length);
  return found;
}
