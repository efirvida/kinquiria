import { type Insertion, writeInsertion } from "@kinquiria/formats";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { IconName } from "../../ui/Icon";
import type { Part } from "./build";

/**
 * What the Insert pickers and the completion draw (files-manuscript-references.html), from what `manuscript.references` lists.
 * Nothing is decided here: a row's state and its reason are the server's, which got them from the check the build makes, and
 * the text a row inserts is written by `@kinquiria/formats`, the module the build's scanner shares.
 */
export type PickerKind = "figure" | "table" | "value" | "passage";

type Result = Methods["manuscript.references"]["result"];
type Figure = Extract<Result, { type: "figure" }>["figures"][number];
type Table = Extract<Result, { type: "table" }>["tables"][number];
type Value = Extract<Result, { type: "value" }>["values"][number];
type Passage = Extract<Result, { type: "passage" }>["passages"][number];

export interface ChipView {
  /** `chip chip-supported`, `chip chip-inconclusive`, `chip chip-refuted` or `chip chip-notrun`, with `ref-state`. */
  readonly className: string;
  readonly icon: IconName;
  readonly text: string;
}

export interface RowView {
  /** The id of a reference, or `<entity>/<field>` of a value: what the row stands for. */
  readonly key: string;
  readonly insertable: boolean;
  /** What the row's thumbnail is: the kept figure's image, a drawing of a table, or an icon. */
  readonly thumb:
    | { readonly kind: "image"; readonly path: string }
    | { readonly kind: "table" }
    | { readonly kind: "icon"; readonly icon: IconName };
  /** A title in words, or one in code (a value's name), or the quote of a passage. */
  readonly title: { readonly kind: "text" | "code" | "quote"; readonly text: string };
  readonly meta: readonly Part[];
  /** A second line of words about the row that is not a reason (an SVG is converted when the build copies it). */
  readonly note?: string;
  /** The build's reason, shown as `In the PDF: ?? <id>: <reason>`. */
  readonly reason?: string;
  readonly value?: string;
  readonly chip: ChipView;
  /** The exact text choosing the row writes; absent for a row that cannot be inserted. */
  readonly insertion?: string;
}

export interface PickerView {
  readonly icon: IconName;
  readonly title: string;
  readonly filterLabel: string;
  readonly placeholder: string;
  readonly listLabel: string;
  readonly count: string;
  readonly rows: readonly RowView[];
}

const kept = (text: string): ChipView => ({
  className: "chip chip-supported ref-state",
  icon: "check-circle",
  text,
});
const changed: ChipView = {
  className: "chip chip-inconclusive ref-state",
  icon: "alert",
  text: "Changed since kept",
};
const refused = (text: string): ChipView => ({
  className: "chip chip-refuted ref-state",
  icon: "x-circle",
  text,
});

/** "fatigue-sn-fit.ipynb · cell 5 · run 0411 · ", for the line a figure or a table is described by. */
function from(row: {
  readonly notebook?: string | undefined;
  readonly cell?: string | undefined;
  readonly run?: number | undefined;
}): Part[] {
  const parts = where(row);
  return parts.length === 0 ? [] : [`${parts[0]} · `];
}

function where(row: {
  readonly notebook?: string | undefined;
  readonly cell?: string | undefined;
  readonly run?: number | undefined;
}): Part[] {
  const parts: string[] = [];
  if (row.notebook !== undefined) parts.push(row.notebook.split("/").at(-1) as string);
  if (row.cell !== undefined) parts.push(`cell ${row.cell}`);
  if (row.run !== undefined) parts.push(`run ${row.run}`);
  return parts.length === 0 ? [] : [parts.join(" · ")];
}

function artifactChip(row: Figure | Table): ChipView {
  switch (row.state) {
    case "kept":
      return kept(row.format === "svg" ? "Kept, SVG" : "Kept");
    case "changed":
      return changed;
    case "missing":
      return refused("File missing");
    case "too_large":
      return refused("Too large");
    case "unsupported":
      return refused("Cannot be included");
  }
}

function figureRow(row: Figure): RowView {
  const insertion: Insertion = { kind: "figure", id: row.id };
  return {
    key: row.id,
    insertable: row.insertable,
    thumb:
      row.state === "missing"
        ? { kind: "icon", icon: "link-off" }
        : row.state === "unsupported"
          ? { kind: "icon", icon: "image" }
          : { kind: "image", path: row.artifact },
    title: { kind: "text", text: row.title },
    meta: [...from(row), { code: row.id }],
    ...(row.state === "kept" && row.format === "svg"
      ? { note: "An SVG file: the build converts it to an image at 300 ppi when it copies it." }
      : {}),
    ...(row.reason === undefined ? {} : { reason: `?? ${row.id}: ${row.reason}` }),
    chip: artifactChip(row),
    ...(row.insertable ? { insertion: writeInsertion(insertion) } : {}),
  };
}

function tableRow(row: Table): RowView {
  const size = row.rows === undefined ? undefined : `${row.rows} rows, ${row.columns} columns`;
  return {
    key: row.id,
    insertable: row.insertable,
    thumb: { kind: "table" },
    title: { kind: "text", text: row.title },
    meta: [
      ...from(row),
      ...(row.state === "kept" && size !== undefined ? [`${size} · `] : []),
      { code: row.id },
    ],
    ...(row.reason === undefined ? {} : { reason: `?? ${row.id}: ${row.reason}` }),
    chip: artifactChip(row),
    ...(row.insertable ? { insertion: writeInsertion({ kind: "table", id: row.id }) } : {}),
  };
}

function valueRow(row: Value): RowView {
  return {
    key: row.name,
    insertable: row.insertable,
    thumb: { kind: "icon", icon: "list-checks" },
    title: { kind: "code", text: row.name },
    meta: [`${row.kind} ${row.entity}`],
    ...(row.value === undefined ? {} : { value: row.value }),
    ...(row.reason === undefined ? {} : { reason: `?? ${row.name}: ${row.reason}` }),
    chip:
      row.state === "admitted"
        ? kept("Admitted")
        : { className: "chip chip-inconclusive ref-state", icon: "alert", text: "Drifted" },
    ...(row.insertable
      ? { insertion: writeInsertion({ kind: "value", entity: row.entity, field: row.field }) }
      : {}),
  };
}

function passageRow(row: Passage): RowView {
  const meta: Part[] = [`${row.source} · `];
  if (row.citeKey !== undefined) meta.push({ code: row.citeKey }, " · ");
  else meta.push("a project file · ");
  if (row.state === "page") meta.push(`PDF page ${row.page} · `);
  else if (row.state === "no_page") meta.push("no PDF page · ");
  meta.push({ code: row.id });
  return {
    key: row.id,
    insertable: row.insertable,
    thumb: { kind: "icon", icon: "quote" },
    title: { kind: "quote", text: row.quote === undefined ? "" : `“${row.quote}”` },
    meta,
    ...(row.reason === undefined ? {} : { reason: `?? ${row.id}: ${row.reason}` }),
    chip:
      row.state === "page"
        ? kept("Cites with page")
        : row.state === "no_page"
          ? { className: "chip chip-notrun ref-state", icon: "minus-circle", text: "No page" }
          : refused("No citation key"),
    ...(row.insertable ? { insertion: writeInsertion({ kind: "passage", id: row.id }) } : {}),
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const countLine = (rows: readonly RowView[], what: string) =>
  `${what}. ${rows.filter((r) => r.insertable).length} can be inserted.`;

/** The picker of one type, drawn as the mockup's #picker-<type>. */
export function pickerOf(result: Result): PickerView {
  switch (result.type) {
    case "figure": {
      const rows = result.figures.map(figureRow);
      return {
        icon: "image",
        title: "Figure from an artifact",
        filterLabel: "Filter the kept figures",
        placeholder: "Filter by title, notebook or id",
        listLabel: "Kept figures of the project",
        count: countLine(rows, plural(rows.length, "kept figure", "kept figures")),
        rows,
      };
    }
    case "table": {
      const rows = result.tables.map(tableRow);
      return {
        icon: "table",
        title: "Table from a run",
        filterLabel: "Filter the kept tables",
        placeholder: "Filter by title, notebook or id",
        listLabel: "Kept tables of the project",
        count: countLine(rows, plural(rows.length, "kept table", "kept tables")),
        rows,
      };
    }
    case "value": {
      const rows = result.values.map(valueRow);
      return {
        icon: "list-checks",
        title: "Value from the ledger",
        filterLabel: "Filter the admitted values",
        placeholder: "Filter by entity, field or label",
        listLabel: "Admitted values of the ledger",
        count: countLine(rows, plural(rows.length, "value", "values")),
        rows,
      };
    }
    case "passage": {
      const rows = result.passages.map(passageRow);
      return {
        icon: "quote",
        title: "Passage from a source",
        filterLabel: "Filter the kept passages",
        placeholder: "Filter by quote, source or id",
        listLabel: "Kept passages of the project",
        count: `${countLine(rows, plural(rows.length, "passage", "passages"))} The PDF shows the citation with its page; the quote is not printed.`,
        rows,
      };
    }
  }
}

/** The text a row is found by: everything it shows, lower-cased. */
export const haystack = (row: RowView): string =>
  [
    row.key,
    row.title.text,
    row.note ?? "",
    row.value ?? "",
    ...row.meta.map((part) => (typeof part === "string" ? part : part.code)),
  ]
    .join(" ")
    .toLowerCase();

/** The rows a filter keeps: every word typed is somewhere in the row. */
export function filtered(rows: readonly RowView[], query: string): readonly RowView[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length === 0
    ? rows
    : rows.filter((row) => words.every((w) => haystack(row).includes(w)));
}

/** The first row the keyboard may stand on after a move: arrows skip rows that cannot be inserted. */
export function step(rows: readonly RowView[], from: number, direction: 1 | -1): number {
  if (rows.length === 0) return -1;
  for (let i = 1; i <= rows.length; i++) {
    const at = (from + direction * i + rows.length * 2) % rows.length;
    if (rows[at]?.insertable) return at;
  }
  return from;
}
