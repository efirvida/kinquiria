import {
  type Insertion,
  shownBeside,
  shownNumber,
  texEscape,
  type ValueBeside,
  writeInsertion,
  writeMacro,
} from "@kinquiria/formats";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg, plural } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
import { listOf } from "../../i18n/list.ts";
import type { IconName } from "../../ui/Icon";
import { baseName } from "../../ui/paths.ts";
import type { Retraction } from "../../ui/RetractionMark.tsx";

/**
 * What the Insert window and the completion offer of the things the project keeps (files-manuscript.html #insert-value and the
 * others), from what `manuscript.references` lists. Nothing is decided here: whether a row can go in is the server's answer, from
 * the check the build makes, and the text it writes is `@kinquiria/formats`', the module the build's scanner shares.
 */
export type PickerKind = "figure" | "table" | "value" | "passage" | "note";

type Result = Methods["manuscript.references"]["result"];
type Kept =
  | Extract<Result, { type: "figure" }>["figures"][number]
  | Extract<Result, { type: "table" }>["tables"][number];
export type ValueChoice = Extract<Result, { type: "value" }>["values"][number];
export type KeptChoice = Kept;
/** One number of a table the person kept, as it goes into the text (ADR-0084 decision 7). */
export type OwnValue = Methods["manuscript.value.look"]["result"];

export interface RowView {
  /** The id of a reference, or `<entity>/<field>` of a value: what the row stands for. */
  readonly key: string;
  readonly icon: IconName;
  readonly title: string;
  readonly meta: string;
  readonly value?: string;
  /** The exact text choosing the row writes; absent for a row that cannot go in, which has a `reason`. */
  readonly insertion?: string;
  /** The words of the insertion that the person writes over: they are selected. */
  readonly toWrite?: string;
  /** A table one number is taken from: there is nothing to write until it is chosen. */
  readonly cells?: KeptChoice;
  /** What takes the place of the name alone, when another one is chosen for it. */
  readonly name: string;
  readonly reason?: string;
  /** A reference that was retracted, or is reported to be. */
  readonly retraction?: Retraction | undefined;
}

/** The figure of a paper that a table was read from, when it was. */
const estimateOf = (row: Kept) => ("estimate" in row ? row.estimate : undefined);
/** The figure or the table of a paper that this one is from. */
const paperOf = (row: Kept) => estimateOf(row) ?? ("printed" in row ? row.printed : undefined);

/** "fatigue-sn-fit.ipynb, cell 5", "Figure 5, Wang and Li 2022" or "life.csv" */
export function madeBy(row: Kept): string {
  const paper = paperOf(row);
  if (paper !== undefined) return paper.from;
  const file = row.composed ?? row.file;
  if (file !== undefined) return baseName(file);
  const notebook = row.notebook?.split("/").at(-1);
  const cell = row.cellNumber;
  if (notebook === undefined) return "";
  return cell === undefined ? notebook : `${notebook}, ${i18n._(msg`cell ${{ cell }}`)}`;
}

/** "b · Mammalia": what the table calls the column and the row of a number. */
export function placeOf({ row, column, rowAt, columnAt }: OwnValue): string {
  return [
    column || i18n._(msg`column ${{ column: columnAt }}`),
    row || i18n._(msg`row ${{ row: rowAt }}`),
  ].join(" · ");
}

/** What the person leaves out of what a table says beside a number, and the unit when they write another. */
export interface Put {
  readonly unit?: string;
  readonly without: readonly Part[];
}
export type Part = "spread" | "interval" | "n";
export const PUT_ALL: Put = { without: [] };

/** What goes after the number in the text (ADR-0095); `language` is that of the manuscript. */
export function besideOwn(own: OwnValue, put = PUT_ALL, language?: string): ValueBeside {
  const { spread, uncertainty, low, high, level, n } = own;
  const unit = put.unit ?? own.unit;
  const has = (part: Part) => !put.without.includes(part);
  return {
    ...(unit === undefined ? {} : { unit }),
    // A record of before says how sure it is and not in what sense: it was written after a ±.
    ...(uncertainty === undefined || !has("spread") ? {} : { spread: spread ?? "±" }),
    ...(low === undefined || high === undefined || !has("interval")
      ? {}
      : { interval: level === undefined ? {} : { level } }),
    ...(n === undefined || !has("n") ? {} : { n: true }),
    language,
  };
}

/** The number as the text prints it, with what goes beside it. */
export const ownNumber = (own: OwnValue, beside = besideOwn(own, PUT_ALL, i18n.locale)): string =>
  `${grouped(own.value)}${shownBeside(beside, own)}`;

const PARTS: readonly Part[] = ["spread", "interval", "n"];
/** Each thing that can go between the brackets, with its words: "SE 0.8", "n = 16". A ± goes with its number always. */
export function partsOf(own: OwnValue, language?: string): { part: Part; words: string }[] {
  return PARTS.flatMap((part) => {
    if (part === "spread" && (own.spread ?? "±") === "±") return [];
    const without = PARTS.filter((one) => one !== part);
    const words = shownBeside(besideOwn(own, { unit: "", without }, language), own);
    return words === "" ? [] : [{ part, words: words.slice(2, -1) }];
  });
}

/** Where a number comes from, for the window and for the Details. */
export const ownFacts = ({ from, estimate }: OwnValue): [string, string][] => [
  ...(from === undefined ? [] : [[i18n._(msg`From`), from] as [string, string]]),
  ...(estimate === undefined
    ? []
    : [[i18n._(msg`Kind`), i18n._(msg`An estimate, read from a figure`)] as [string, string]]),
];

/** The row of a number that is in the text already, or that is chosen now. */
export const ownRow = (own: OwnValue, beside = besideOwn(own)): RowView => {
  const { entity, credit } = own;
  return {
    key: `${entity}/value`,
    name: `${entity}/value`,
    icon: "list-checks",
    title: placeOf(own),
    meta: own.resultTitle,
    value: own.value,
    insertion: writeInsertion({
      kind: "value",
      entity,
      field: "value",
      beside,
      ...(credit === undefined ? {} : { credit }),
    }),
  };
};

/** Why a kept file cannot go in, in the words of the page; what only the build knows is said as it says it. */
export function whyNot(row: Kept): string | undefined {
  switch (row.state) {
    case "kept":
      return undefined;
    case "changed":
      if (row.file !== undefined)
        return i18n._(msg`It changed since it was kept. Put it in again from its file`);
      return estimateOf(row) === undefined
        ? i18n._(msg`It changed since it was kept. Keep it again in the notebook`)
        : i18n._(msg`It changed since it was kept. Put it in again from its chart`);
    case "missing":
      return i18n._(msg`Its file is missing`);
    case "too_large":
      if ("rows" in row && row.rows !== undefined) {
        const { rows } = row;
        return i18n._(
          msg`${{ rows }} rows, and 40 is the most a page takes. It is not cut, so it cannot go in`,
        );
      }
      return row.reason ?? i18n._(msg`It cannot go into a PDF`);
    case "unsupported":
      return row.reason ?? i18n._(msg`It cannot go into a PDF`);
  }
}

/** What happened since to a kept file that still goes in: it was kept again, or its data changed. */
export const sinceKept = (row: Kept): string[] => [
  ...(row.newer === undefined
    ? []
    : [i18n._(msg`There is a newer one. The PDF shows this one until you choose it.`)]),
  ...(row.oldData === undefined
    ? []
    : [i18n._(msg`Made with an earlier version of ${{ files: listOf(row.oldData) }}.`)]),
];

const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function keptRow(kind: "figure" | "table", row: Kept): RowView {
  const reason = whyNot(row);
  const size =
    "rows" in row && row.rows !== undefined && row.columns !== undefined
      ? `${i18n._(msg`${plural({ rows: row.rows }, { one: "# row", other: "# rows" })}`)}, ${i18n._(
          msg`${plural({ columns: row.columns }, { one: "# column", other: "# columns" })}`,
        )}`
      : undefined;
  const svg =
    kind === "figure" && row.format === "svg"
      ? i18n._(msg`An SVG file: the build makes an image of it at 300 ppi`)
      : undefined;
  const credit = paperOf(row)?.credit;
  const toWrite =
    row.unnamed === undefined
      ? undefined
      : kind === "figure"
        ? i18n._(msg`What the figure shows`)
        : i18n._(msg`What the table shows`);
  const insertion: Insertion = {
    kind,
    id: row.id,
    ...(kind === "table" && credit !== undefined ? { credit } : {}),
    ...(toWrite === undefined ? {} : { caption: toWrite }),
  };
  return {
    key: row.id,
    name: row.id,
    icon: kind === "figure" ? "image" : "table",
    title: row.title === "" ? row.id : row.title,
    meta: [madeBy(row), size, svg].filter(Boolean).join(". "),
    ...(row.insertable
      ? { insertion: writeInsertion(insertion), ...(toWrite === undefined ? {} : { toWrite }) }
      : { reason: sentence(reason ?? row.reason ?? "") }),
  };
}

/** Whether a row can be chosen: it has something to write, or a number to choose. */
export const canChoose = (row: RowView): boolean =>
  row.insertion !== undefined || row.cells !== undefined;
export const offered = (rows: readonly RowView[]): readonly RowView[] => [
  ...rows.filter(canChoose),
  ...rows.filter((row) => !canChoose(row)),
];

/** The values there are, and the tables a number can be taken from. One too long for a page is not: only one number goes in. */
export const valueRows = (
  values: Extract<Result, { type: "value" }>,
  tables: Extract<Result, { type: "table" }> | undefined,
  language?: string,
): readonly RowView[] =>
  offered([
    ...choicesOf(values, language),
    ...(values.closed === undefined ? (tables?.tables ?? []) : []).map((table) => {
      const { insertion: _, reason, ...row } = keptRow("table", table);
      return table.insertable || (table.state === "too_large" && table.rows !== undefined)
        ? { ...row, cells: table }
        : { ...row, reason: reason ?? "" };
    }),
  ]);

/** The rows of one type, the ones that can go in first. */
export function choicesOf(result: Result, language?: string): readonly RowView[] {
  const rows = ((): RowView[] => {
    switch (result.type) {
      case "figure":
        return result.figures.map((row) => keptRow("figure", row));
      case "table":
        return result.tables.map((row) => keptRow("table", row));
      case "value":
        return result.values.flatMap((row) => {
          // How sure a number is goes in with it.
          if (row.own !== undefined) {
            const { own } = row;
            return row.field === "value" ? [ownRow(own, besideOwn(own, PUT_ALL, language))] : [];
          }
          return {
            key: row.name,
            name: row.name,
            icon: "list-checks",
            title: row.name,
            meta:
              row.kind === "claim"
                ? i18n._(msg`claim ${{ claim: row.entity }}`)
                : `${row.kind} ${row.entity}`,
            ...(row.value === undefined ? {} : { value: row.value }),
            ...(row.insertable
              ? {
                  insertion: writeInsertion({
                    kind: "value",
                    entity: row.entity,
                    field: row.field,
                  }),
                }
              : { reason: sentence(row.reason ?? "") }),
          };
        });
      case "note":
        return result.notes.map((row) => ({
          key: row.id,
          name: row.id,
          icon: "sticky-note",
          title: row.title,
          meta: row.by === "agent" ? i18n._(msg`An answer of the agent`) : i18n._(msg`Your note`),
          ...(row.insertable
            ? { insertion: writeMacro("kqnote", row.id) }
            : { reason: sentence(row.reason ?? "") }),
        }));
      case "passage":
        return result.passages.map((row) => {
          const { page } = row;
          const source = row.source === "" ? i18n._(msg`A file of the project`) : row.source;
          return {
            key: row.id,
            name: row.id,
            icon: "text-quote",
            title: row.quote === undefined ? row.id : `“${row.quote}”`,
            meta: page === undefined ? source : `${source}, ${i18n._(msg`p. ${{ page }}`)}`,
            ...(row.insertable
              ? { insertion: writeInsertion({ kind: "passage", id: row.id }) }
              : { reason: sentence(row.reason ?? "") }),
          };
        });
    }
  })();
  return offered(rows);
}

/** The words of a passage between quotation marks, and its citation after them. */
export const quotation = (words: string, insertion: string): string =>
  `\`\`${texEscape(words.replace(/\s+/g, " "))}''~${insertion}`;

/** The text a row is found by: everything it shows, lower-cased. */
export const haystack = (row: RowView): string =>
  [row.key, row.title, row.meta, row.value ?? "", row.reason ?? ""].join(" ").toLowerCase();

/** The rows a filter keeps: every word typed is somewhere in the row. */
export function filtered(rows: readonly RowView[], query: string): readonly RowView[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length === 0
    ? rows
    : rows.filter((row) => words.every((word) => haystack(row).includes(word)));
}

/** The next row the keyboard may stand on: the ones that cannot go in are passed over. */
export function step(rows: readonly RowView[], from: number, direction: 1 | -1): number {
  for (let at = from + direction; at >= 0 && at < rows.length; at += direction) {
    const row = rows[at];
    if (row !== undefined && canChoose(row)) return at;
  }
  return from;
}

/** A number with its thousands apart, as it is read; what is not a plain number stays as it is. */
export const grouped = (value: string): string =>
  shownNumber(value).replace(
    /^(−?)(\d{5,})(?=(?:\.\d+)?$)/,
    (_, sign: string, digits: string) => `${sign}${digits.replace(/\B(?=(\d{3})+$)/g, "\u202f")}`,
  );

/** What stands between two things put in at once, when it is not a list in words. */
const BETWEEN: Partial<Record<InsertedKind, string>> = {
  figure: "\n\n",
  table: "\n\n",
  passage: " ",
  note: " ",
};
type InsertedKind = PickerKind | "citation" | "label";

/**
 * Several things of one kind as one: a citation names all its sources, references and numbers are a list in the
 * language of the manuscript, and the rest go one after the other.
 */
export function together(
  kind: InsertedKind,
  rows: readonly RowView[],
  language?: string,
): RowView | undefined {
  const [first] = rows;
  if (first === undefined || rows.length === 1) return first;
  const name = rows.map((row) => row.name).join(",");
  const parts = rows.map((row) => row.insertion ?? "");
  const between = BETWEEN[kind];
  return {
    ...first,
    name,
    insertion:
      kind === "citation"
        ? (first.insertion ?? "\\cite{}").replace(/\{.*\}$/, () => `{${name}}`)
        : between === undefined
          ? new Intl.ListFormat(language ?? "en").format(parts)
          : parts.join(between),
  };
}
