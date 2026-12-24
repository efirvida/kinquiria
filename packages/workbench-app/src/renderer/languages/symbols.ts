import { outlineOf } from "@kinquiria/formats";

/** A place of a text that has a name: a heading, a function, an entry. `level` nests them, from 0. */
export interface NamedPlace {
  readonly name: string;
  /** 1-based. */
  readonly line: number;
  readonly level: number;
  readonly kind: "heading" | "function" | "class" | "entry";
}

const eachLine = (text: string, read: (line: string) => Omit<NamedPlace, "line"> | undefined) =>
  text.split(/\r?\n/).flatMap((line, at) => {
    const found = read(line);
    return found === undefined ? [] : [{ ...found, line: at + 1 }];
  });

function markdown(text: string): NamedPlace[] {
  let fence: string | undefined;
  return eachLine(text, (line) => {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark !== undefined) {
      if (fence === undefined) fence = mark;
      else if (mark.startsWith(fence)) fence = undefined;
      return undefined;
    }
    const heading = fence === undefined ? /^(#{1,6})\s+(.+?)\s*#*$/.exec(line) : null;
    return heading === null
      ? undefined
      : { name: heading[2] ?? "", level: (heading[1] ?? "#").length - 1, kind: "heading" };
  });
}

const python = (text: string): NamedPlace[] =>
  eachLine(text, (line) => {
    const found = /^(\s*)(?:async\s+)?(def|class)\s+([\p{L}_][\p{L}\p{N}_]*)/u.exec(line);
    if (found === null) return undefined;
    const indent = (found[1] ?? "").replaceAll("\t", "    ").length;
    return {
      name: found[3] ?? "",
      level: Math.floor(indent / 4),
      kind: found[2] === "class" ? "class" : "function",
    };
  });

/** One pattern whose first group that matched is the name. */
const byPattern = (pattern: RegExp, kind: NamedPlace["kind"]) => (text: string) =>
  eachLine(text, (line) => {
    const name = pattern.exec(line)?.slice(1).find(Boolean);
    return name === undefined ? undefined : { name, level: 0, kind };
  });

const READ: Readonly<Record<string, (text: string) => NamedPlace[]>> = {
  latex: (text) =>
    outlineOf(text).map(({ level, title, line }) => ({
      name: title,
      level,
      line,
      kind: "heading",
    })),
  markdown,
  python,
  r: byPattern(/^\s*([\p{L}.][\p{L}\p{N}._]*)\s*(?:<-|=)\s*function\b/u, "function"),
  julia: byPattern(
    /^\s*(?:function\s+([\p{L}_][\p{L}\p{N}_!.]*)|(?:mutable\s+)?struct\s+([\p{L}_][\p{L}\p{N}_]*)|([\p{L}_][\p{L}\p{N}_!]*)\([^=]*\)\s*=(?!=))/u,
    "function",
  ),
  bibtex: byPattern(/^\s*@(?!comment|string|preamble)[a-z]+\s*[{(]\s*([^\s,]+)/i, "entry"),
  yaml: byPattern(/^([^\s#:-][^:#]*):(?:\s|$)/, "entry"),
  ini: byPattern(/^\s*\[{1,2}([^\]]+)\]/, "heading"),
};

/** The languages whose texts have named places to go to. */
export const NAMED_LANGUAGES = Object.keys(READ);
export const namedPlaces = (language: string, text: string): readonly NamedPlace[] =>
  READ[language]?.(text) ?? [];
