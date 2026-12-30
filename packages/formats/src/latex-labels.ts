/** The labels of a LaTeX text and the places that refer to them, by the same reading of comments as `scanLatex`. */

import { balanced } from "./latex-braces.js";
import { maskDefinitions } from "./latex-definitions.js";
import { FLOATS } from "./latex-floats.js";
import { maskHidden, scanLatex } from "./latex-macros.js";
import { readableLatex } from "./latex-text.js";

export type LabelKind = "equation" | "figure" | "table" | "section" | "statement";

/** The usual names of the environments that state something to be proved, in the languages of the application. */
const STATEMENTS =
  /^(theorem|thm|theo|lemma|lem|proposition|prop|corollary|cor|coro|fact|claim|teorema|teo|lema|proposicion|corolario)$/;
/** What `\newtheorem` also numbers and nobody proves. */
const NOT_PROVED =
  /^(def|rem|exam|exmp|exer|ejem|ejer|note|nota|obs|assum|supo|hypo|hipo|axiom|conj|question|preg|problem)/;

/** The environments that a text defines with `\newtheorem` for what is proved. */
export const statementsOf = (text: string): readonly string[] =>
  [...maskHidden(text).matchAll(/\\newtheorem\*?\s*\{([A-Za-z]+)\}/g)].flatMap(([, name = ""]) =>
    NOT_PROVED.test(name.toLowerCase()) ? [] : [name],
  );

/** A name between braces: where it is written and which it is. */
export interface NameUse {
  readonly name: string;
  /** Offsets of the name itself. */
  readonly from: number;
  readonly to: number;
  /** 1-based. */
  readonly line: number;
}
export interface LabelUse extends NameUse {
  /** What it names: the environment it is in, or the section it is under. */
  readonly kind: LabelKind;
}

const TOKEN =
  /\\(begin|end)\s*\{([A-Za-z]+)\*?\}|\\label\s*\{([^{}]*)\}|\\(?:ref|eqref|pageref|autoref|nameref|vref|[cC]ref|subref)\*?\s*\{([^{}]*)\}/g;
const KINDS: Readonly<Record<string, LabelKind>> = {
  equation: "equation",
  align: "equation",
  gather: "equation",
  multline: "equation",
  eqnarray: "equation",
  flalign: "equation",
  subequations: "equation",
  ...FLOATS,
  subfigure: "figure",
  subtable: "table",
};

/** `statements`: the environments that other files of the document define for what is proved. */
export function scanLabels(
  text: string,
  statements: Iterable<string> = [],
): {
  readonly labels: readonly LabelUse[];
  readonly refs: readonly NameUse[];
} {
  const visible = maskHidden(text);
  const proved = new Set([...statements, ...statementsOf(text)]);
  const kindOf = (name: string): LabelKind | undefined =>
    KINDS[name] ??
    (proved.has(name) || STATEMENTS.test(name.toLowerCase()) ? "statement" : undefined);
  const labels: LabelUse[] = [];
  const refs: NameUse[] = [];
  const open: string[] = [];
  let line = 1;
  let read = 0;
  const lineAt = (offset: number): number => {
    for (; read < offset; read++) if (text[read] === "\n") line++;
    return line;
  };
  for (const match of visible.matchAll(TOKEN)) {
    const at = match.index as number;
    const [whole, edge, environment, label, ref] = match;
    if (edge === "begin") open.push(environment as string);
    else if (edge === "end") {
      const last = open.lastIndexOf(environment as string);
      if (last >= 0) open.length = last;
    } else {
      // `\cref` takes several names with commas between them.
      const inside = (label ?? ref) as string;
      let from = at + whole.length - 1 - inside.length;
      for (const raw of label === undefined ? inside.split(",") : [inside]) {
        const name = raw.trim();
        const start = from + raw.length - raw.trimStart().length;
        from += raw.length + 1;
        if (name === "") continue;
        const use = { name, from: start, to: start + name.length, line: lineAt(start) };
        if (label === undefined) refs.push(use);
        else
          labels.push({
            ...use,
            kind: open.map(kindOf).findLast((kind) => kind !== undefined) ?? "section",
          });
      }
    }
  }
  return { labels, refs };
}

/** The LaTeX a label names: the environment it is in, or its line. Nothing when the text no longer has the label. */
export function labelledText(text: string, label: string): string | undefined {
  // What is commented out is not of the text, and it is as long there as it was.
  const visible = maskHidden(text);
  const at = [...visible.matchAll(/\\label\s*\{([^}]*)\}/g)].find(
    ([, name = ""]) => name.trim() === label,
  )?.index;
  if (at === undefined) return undefined;
  const open: { name: string; from: number }[] = [];
  let shown: string | undefined;
  for (const found of visible.matchAll(/\\(begin|end)\s*\{([^}]*)\}/g)) {
    const [whole, way, name = ""] = found;
    if (way === "begin") {
      if (found.index > at && open.length === 0) break;
      open.push({ name, from: found.index });
      continue;
    }
    const last = open.pop();
    if (last === undefined || last.name !== name) break;
    // One that began after the label is inside what the label names: a theorem has equations and lists.
    if (found.index < at || last.from > at) continue;
    if (name !== "document") shown = text.slice(last.from, found.index + whole.length);
    break;
  }
  if (shown === undefined || /^\\begin\{(abstract|appendix|appendices)\}/.test(shown)) {
    const from = text.lastIndexOf("\n", at) + 1;
    const to = text.indexOf("\n", at);
    shown = text.slice(from, to < 0 ? undefined : to).trim();
  }
  return shown;
}

/** Whether two equations are written the same: the name of the label and the spaces do not count. */
export const sameEquation = (a: string, b: string): boolean => {
  const [one, other] = [a, b].map((text) =>
    maskHidden(text)
      .replace(/\\label\{[^}]*\}/g, "")
      .replace(/\s+/g, ""),
  );
  return one === other;
};

/** A figure or a table of the text: the environment LaTeX numbers, whatever is in it. */
export interface Float {
  readonly kind: "figure" | "table";
  /** 1-based. */
  readonly line: number;
  /** Its caption as it is written; absent when it has none, and LaTeX gives it no number then. */
  readonly caption?: string;
  /** False when its caption has a star, or it has none. */
  readonly numbered: boolean;
  /** The kept results it draws, by their id, and the pictures it names, by their path as it is written. */
  readonly kept: readonly string[];
  readonly pictures: readonly string[];
}

/** The figures and the tables of a text, in the order they are written. */
export function scanFloats(text: string): readonly Float[] {
  const visible = maskDefinitions(maskHidden(text));
  const { macros } = scanLatex(text);
  const floats: Float[] = [];
  let open: { name: string; from: number } | undefined;
  let line = 1;
  let read = 0;
  for (const found of visible.matchAll(/\\(begin|end)\s*\{([A-Za-z]+)\*?\}/g)) {
    const [, edge, name = ""] = found;
    const kind = FLOATS[name];
    if (kind === undefined) continue;
    if (edge === "begin") {
      open ??= { name, from: found.index };
      continue;
    }
    if (open?.name !== name) continue;
    const { from } = open;
    open = undefined;
    for (; read < from; read++) if (text[read] === "\n") line++;
    // The caption of a part of it comes before its own: the last one outside the parts is its own.
    const inside = visible
      .slice(from, found.index)
      .replace(/\\begin\s*\{(sub(?:figure|table))\}[\s\S]*?\\end\s*\{\1\}/g, (part) =>
        " ".repeat(part.length),
      );
    const captions = [...inside.matchAll(/\\caption(\*?)\s*(?:\[[^\]]*\])?\s*\{/g)];
    const last = captions.at(-1);
    const caption =
      last === undefined ? undefined : readableLatex(balanced(inside, last.index + last[0].length));
    floats.push({
      kind,
      line,
      ...(caption === undefined || caption === "" ? {} : { caption }),
      numbered: captions.some(([, star]) => star === ""),
      kept: macros
        .filter(
          ({ macro, start }) =>
            (macro === "kqfigure" || macro === "kqtable") && start > from && start < found.index,
        )
        .map(({ argument }) => argument),
      pictures: [
        ...visible
          .slice(from, found.index)
          .matchAll(/\\includegraphics\*?\s*(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g),
      ].map(([, path = ""]) => path.trim()),
    });
  }
  return floats;
}
