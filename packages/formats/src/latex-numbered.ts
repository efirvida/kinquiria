/**
 * A LaTeX text with its numbers written out, for a reader that does not count: a converter to another format knows neither
 * the number of an equation nor that of a table, and drops what `\cref` says. Sections, figures, tables and equations are
 * counted here as the standard classes count them, each number is written where it is printed, and each reference to one of
 * them becomes that number. A reference to anything else (an item, a theorem, a page) stays as it was.
 */
import { argumentsOf, bracedAt, environmentsOf } from "./latex-document.js";
import { declaredLanguage } from "./latex-language.js";
import { maskHidden } from "./latex-macros.js";

type Kind = "section" | "appendix" | "figure" | "table" | "equation";
interface Numbered {
  readonly kind: Kind;
  readonly number: string;
}
interface Edit {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

/** The name of each kind, and of several of it. */
type Names = Readonly<Record<Kind, readonly [one: string, several: string]>> & {
  readonly and: string;
};
const ENGLISH: Names = {
  section: ["section", "sections"],
  appendix: ["appendix", "appendices"],
  figure: ["figure", "figures"],
  table: ["table", "tables"],
  equation: ["equation", "equations"],
  and: "and",
};
const NAMES: Readonly<Record<string, Names>> = {
  es: {
    section: ["sección", "secciones"],
    appendix: ["apéndice", "apéndices"],
    figure: ["figura", "figuras"],
    table: ["tabla", "tablas"],
    equation: ["ecuación", "ecuaciones"],
    and: "y",
  },
  pt: {
    section: ["seção", "seções"],
    appendix: ["apêndice", "apêndices"],
    figure: ["figura", "figuras"],
    table: ["tabela", "tabelas"],
    equation: ["equação", "equações"],
    and: "e",
  },
  fr: {
    section: ["section", "sections"],
    appendix: ["annexe", "annexes"],
    figure: ["figure", "figures"],
    table: ["tableau", "tableaux"],
    equation: ["équation", "équations"],
    and: "et",
  },
  de: {
    section: ["Abschnitt", "Abschnitte"],
    appendix: ["Anhang", "Anhänge"],
    figure: ["Abbildung", "Abbildungen"],
    table: ["Tabelle", "Tabellen"],
    equation: ["Gleichung", "Gleichungen"],
    and: "und",
  },
  it: {
    section: ["sezione", "sezioni"],
    appendix: ["appendice", "appendici"],
    figure: ["figura", "figure"],
    table: ["tabella", "tabelle"],
    equation: ["equazione", "equazioni"],
    and: "e",
  },
};
const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

const LEVELS = ["chapter", "section", "subsection", "subsubsection"];
/** Environments that print one number, and those that print one in each row. */
const ONE = ["equation", "multline"];
const ROWS = ["align", "gather", "eqnarray", "flalign", "alignat"];
const FLOATS: Readonly<Record<string, "figure" | "table">> = {
  figure: "figure",
  "figure*": "figure",
  wrapfigure: "figure",
  SCfigure: "figure",
  sidewaysfigure: "figure",
  table: "table",
  "table*": "table",
  wraptable: "table",
  longtable: "table",
  sidewaystable: "table",
};
const PARTS = ["subfigure", "subtable"];
const TOKEN =
  /\\begin\s*\{([A-Za-z]+\*?)\}|\\end\s*\{([A-Za-z]+\*?)\}|\\(chapter|section|subsection|subsubsection)(\*?)(?![A-Za-z@])|\\(caption|subcaption)(?:of)?(\*?)(?![A-Za-z@])|\\(appendix)(?![A-Za-z@])|\\label\s*\{([^{}]*)\}/g;
const REFERENCE = /\\(ref|eqref|autoref|cref|Cref|subref|cpageref|labelcref)(\*?)\s*\{([^{}]*)\}/g;

/** Where each row of `visible[from, to)` ends: at a `\\` that is not inside braces or an inner environment. */
function rowsOf(visible: string, from: number, to: number): { from: number; to: number }[] {
  const rows: { from: number; to: number }[] = [];
  let depth = 0;
  let start = from;
  for (let i = from; i < to; i++) {
    const c = visible[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === "\\") {
      if (visible.startsWith("\\begin", i)) depth++;
      else if (visible.startsWith("\\end", i)) depth--;
      else if (visible[i + 1] === "\\" && depth === 0) {
        rows.push({ from: start, to: i });
        start = i + 2;
      }
      i++;
    }
  }
  // After a last `\\` there is no other row.
  if (visible.slice(start, to).trim() !== "") rows.push({ from: start, to });
  return rows;
}

const letter = (n: number, first: "a" | "A"): string => {
  const at = first.charCodeAt(0);
  return n <= 26
    ? String.fromCharCode(at + n - 1)
    : `${letter(Math.floor((n - 1) / 26), first)}${letter(((n - 1) % 26) + 1, first)}`;
};

export function withNumbers(text: string): string {
  const visible = maskHidden(text);
  const names = NAMES[(declaredLanguage(text) ?? "en").slice(0, 2)] ?? ENGLISH;
  const edits: Edit[] = [];
  const known = new Map<string, Numbered>();
  const book =
    /\\documentclass\s*(?:\[[^\]]*\]\s*)?\{(?:book|report|scrbook|scrreprt|memoir)\}/.test(visible);
  /** What a counter begins again with: `\numberwithin{equation}{section}`, or the chapter in a book. */
  const within = new Map<string, string>();
  if (book) for (const one of ["figure", "table", "equation"]) within.set(one, "chapter");
  for (const [, one = "", other = ""] of visible.matchAll(
    /\\(?:numberwithin|counterwithin)\*?\s*\{(\w+)\}\s*\{(\w+)\}/g,
  ))
    within.set(one, other);

  const heads = [0, 0, 0, 0];
  let appendix = false;
  const top = book ? 0 : 1;
  const headNumber = (level: number): string =>
    heads
      .slice(top, level + 1)
      .map((n, i) => (i === 0 && appendix ? letter(Math.max(n, 1), "A") : String(n)))
      .join(".");
  const counts = { figure: 0, table: 0, equation: 0 };
  /** The equations of a `subequations`: the number they share, and how many it has. */
  let shared: { number: string; count: number } | undefined;
  const next = (kind: "figure" | "table" | "equation", own = true): string => {
    if (kind === "equation" && shared !== undefined && own)
      return shared.number + letter(++shared.count, "a");
    const before = within.get(kind);
    const n = ++counts[kind];
    const level = before === undefined ? -1 : LEVELS.indexOf(before);
    return level < top || heads[level] === 0 ? String(n) : `${headNumber(level)}.${n}`;
  };

  /** What a `\label` written here names. An environment gives back, at its end, what was there before it. */
  let current: Numbered | undefined;
  interface Open {
    readonly name: string;
    readonly before: Numbered | undefined;
    parts: number;
    number?: string;
  }
  const open: Open[] = [];
  let skip = 0;

  for (const match of visible.matchAll(TOKEN)) {
    const at = match.index;
    if (at < skip) continue;
    const [whole, begin, end, section, starred, caption, unnumbered, appendixes, label] = match;
    const after = at + whole.length;
    if (begin !== undefined) {
      const bare = begin.replace(/\*$/, "");
      if (ONE.includes(bare) || ROWS.includes(bare)) {
        const [formula] = environmentsOf(visible.slice(at), [bare]);
        if (formula === undefined) continue;
        const from = at + formula.from;
        const to = at + formula.to;
        const rows = ONE.includes(bare) ? [{ from, to }] : rowsOf(visible, from, to);
        for (const row of rows) {
          const inside = visible.slice(row.from, row.to);
          const tag = argumentsOf(inside, ["tag"])[0];
          const none = begin.endsWith("*") || /\\(?:nonumber|notag)(?![A-Za-z])/.test(inside);
          const number =
            tag !== undefined
              ? inside.slice(tag.from, tag.to)
              : none
                ? undefined
                : next("equation");
          for (const one of inside.matchAll(/\\label\s*\{([^{}]*)\}/g)) {
            if (number !== undefined)
              known.set((one[1] ?? "").trim(), { kind: "equation", number });
            const start = row.from + one.index;
            edits.push({ from: start, to: start + one[0].length, text: "" });
          }
          if (tag !== undefined)
            edits.push({ from: row.from + tag.at, to: row.from + tag.to + 1, text: "" });
          if (number === undefined) continue;
          const last = row.from + inside.trimEnd().length;
          edits.push({ from: last, to: last, text: ` \\qquad \\text{(${number})}` });
        }
        skip = to;
        continue;
      }
      open.push({ name: begin, before: current, parts: 0 });
      if (bare === "subequations") {
        const number = next("equation", false);
        shared = { number, count: 0 };
        current = { kind: "equation", number };
      } else if (!PARTS.includes(bare) && FLOATS[begin] === undefined && bare !== "document") {
        // An item or a theorem has a number this does not count.
        if (/^(?:enumerate|thm|theorem|lemma|proposition|corollary|definition)$/.test(bare))
          current = undefined;
      }
    } else if (end !== undefined) {
      const index = open.findLastIndex(({ name }) => name === end);
      if (index < 0) continue;
      const [closed] = open.splice(index);
      if (end === "subequations") shared = undefined;
      if (closed !== undefined && end !== "document") current = closed.before;
    } else if (section !== undefined) {
      if (starred !== "") continue;
      const level = LEVELS.indexOf(section);
      if (level < top) continue;
      heads[level] = (heads[level] ?? 0) + 1;
      heads.fill(0, level + 1);
      for (const [one, other] of within)
        if (LEVELS.indexOf(other) >= level && one in counts) counts[one as keyof typeof counts] = 0;
      const number = headNumber(level);
      current = { kind: appendix ? "appendix" : "section", number };
      // The number is in the title, and the command counts no more.
      const command = at + 1 + section.length;
      edits.push({ from: command, to: command, text: "*" });
      const title = visible.indexOf("{", after);
      const word = appendix && level === top ? `${capital(names.appendix[0])} ` : "";
      if (title >= 0) edits.push({ from: title + 1, to: title + 1, text: `${word}${number}. ` });
    } else if (appendixes !== undefined) {
      appendix = true;
      heads.fill(0);
    } else if (caption !== undefined) {
      if (unnumbered !== "") continue;
      const float = open.findLast(({ name }) => FLOATS[name] !== undefined);
      const kind = float && FLOATS[float.name];
      if (float === undefined || kind === undefined) continue;
      const brace = visible.indexOf("{", after);
      const inPart = open.some(({ name }) => PARTS.includes(name.replace(/\*$/, "")));
      if (inPart || caption === "subcaption") {
        const mark = letter(++float.parts, "a");
        // The number of the whole comes after its parts, most often: it is known when its caption is read.
        float.number ??= next(kind);
        current = { kind, number: `${float.number}${mark}` };
        if (brace >= 0) edits.push({ from: brace + 1, to: brace + 1, text: `(${mark}) ` });
      } else {
        float.number ??= next(kind);
        current = { kind, number: float.number };
        if (brace >= 0)
          edits.push({
            from: brace + 1,
            to: brace + 1,
            text: `\\textbf{${capital(names[kind][0])} ${float.number}.} `,
          });
      }
    } else if (label !== undefined && current !== undefined) known.set(label.trim(), current);
  }

  for (const match of visible.matchAll(REFERENCE)) {
    const [whole, command = "", , inside = ""] = match;
    const wanted = inside.split(",").map((one) => one.trim());
    const found = wanted.flatMap((one) => {
      const it = known.get(one);
      return it === undefined ? [] : [{ ...it, name: one }];
    });
    if (found.length !== wanted.length || found.length === 0) continue;
    const linked = ({ kind, number, name }: Numbered & { name: string }, shown = number) =>
      // An equation has no place of its own to go to in the other format.
      kind === "equation" ? shown : `\\hyperref[${name}]{${shown}}`;
    let written: string;
    if (command === "eqref") written = found.map((one) => `(${one.number})`).join(", ");
    else if (/^(?:autoref|cref|Cref)$/.test(command)) {
      const groups: (typeof found)[] = [];
      for (const one of found) {
        const last = groups.at(-1);
        if (last?.[0]?.kind === one.kind) last.push(one);
        else groups.push([one]);
      }
      const several = (parts: readonly string[]) =>
        parts.length < 2
          ? parts.join("")
          : `${parts.slice(0, -1).join(", ")} ${names.and} ${parts.at(-1)}`;
      written = several(
        groups.map((group, i) => {
          const kind = (group[0] as Numbered).kind;
          const word = names[kind][group.length === 1 ? 0 : 1];
          const shown = group.map((one) =>
            linked(one, kind === "equation" ? `(${one.number})` : one.number),
          );
          return `${command === "Cref" && i === 0 ? capital(word) : word}~${several(shown)}`;
        }),
      );
    } else written = found.map((one) => linked(one)).join(", ");
    edits.push({ from: match.index, to: match.index + whole.length, text: written });
  }

  let out = "";
  let at = 0;
  for (const edit of edits.sort((a, b) => a.from - b.from || a.to - b.to)) {
    if (edit.from < at) continue;
    out += text.slice(at, edit.from) + edit.text;
    at = edit.to;
  }
  return out + text.slice(at);
}

/** The columns of numbers of `siunitx` as columns to the right, which any reader of tables knows. */
export function withPlainColumns(text: string): string {
  const visible = maskHidden(text);
  const edits: Edit[] = [];
  for (const match of visible.matchAll(/\\begin\s*\{(tabular\*?|tabularx|longtable|array)\}/g)) {
    let at = match.index + match[0].length;
    const skipSpace = () => {
      while (/\s/.test(visible[at] ?? "")) at++;
    };
    skipSpace();
    if (/^(?:tabular\*|tabularx)$/.test(match[1] ?? "")) {
      const width = bracedAt(visible, at);
      if (width === undefined) continue;
      at = width.to + 1;
      skipSpace();
    }
    if (visible[at] === "[") at = visible.indexOf("]", at) + 1;
    skipSpace();
    const columns = bracedAt(visible, at);
    if (columns === undefined) continue;
    const written = visible.slice(columns.from, columns.to);
    const plain = written.replace(/S(?:\s*\[[^\]]*\])?/g, "r");
    if (plain !== written) edits.push({ from: columns.from, to: columns.to, text: plain });
  }
  let out = "";
  let at = 0;
  for (const edit of edits) {
    out += text.slice(at, edit.from) + edit.text;
    at = edit.to;
  }
  return out + text.slice(at);
}
