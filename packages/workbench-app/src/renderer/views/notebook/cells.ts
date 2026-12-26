import type { NbCell, NbOutput, Notebook, Row } from "./types";

export const textOf = (cell: { readonly source: string | readonly string[] }): string =>
  typeof cell.source === "string" ? cell.source : cell.source.join("");

/** The text of a value nbformat writes as one string or as its lines; nothing when it is neither. */
export const joined = (value: unknown): string | undefined =>
  typeof value === "string"
    ? value
    : Array.isArray(value) && value.every((part) => typeof part === "string")
      ? value.join("")
      : undefined;

/** The lines Jupyter stores a source as: each keeps its line break, the last has none. */
export const linesOf = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+/g) ?? [];

/** The cell with this text; the very same cell when nothing changed, so that undoing an edit leaves nothing unsaved. */
export function withText(cell: NbCell, text: string): NbCell {
  return textOf(cell) === text ? cell : { ...cell, source: linesOf(text) };
}

/**
 * Whether two cells hold the same thing. A cell the person has not touched is the very object
 * read; an edited one shares every part but `source`, so this never walks the outputs.
 */
export function sameCell(a: NbCell, b: NbCell): boolean {
  if (a === b) return true;
  const left = Object.entries(a);
  if (left.length !== Object.keys(b).length) return false;
  const other = b as unknown as Record<string, unknown>;
  return left.every(([name, value]) =>
    name === "source"
      ? textOf(a) === textOf(b)
      : Object.hasOwn(other, name) && Object.is(value, other[name]),
  );
}

/** Whether the person's cells are the cells in the file, in the same order. */
export const sameCells = (rows: readonly Row[], cells: readonly NbCell[]): boolean =>
  rows.length === cells.length &&
  rows.every((row, index) => {
    const cell = cells[index];
    return cell !== undefined && sameCell(row.cell, cell);
  });

export function withOutputs(cell: NbCell, outputs: readonly NbOutput[]): NbCell {
  return cell.cell_type === "code" ? { ...cell, outputs } : cell;
}

export const outputsOf = (cell: NbCell): readonly NbOutput[] =>
  cell.cell_type === "code" ? cell.outputs : [];

/** What would be written: the notebook as read, with the person's cells in place of its own. */
export const draftOf = (notebook: Notebook, rows: readonly Row[]): Notebook => ({
  ...notebook,
  cells: rows.map((row) => row.cell),
});

/** nbformat 4.5 gave every cell an `id`; an older file's new cells must not have one. */
export const idsAllowed = (notebook: Notebook): boolean => (notebook.nbformat_minor ?? 0) >= 5;

export function newId(taken: ReadonlySet<string>): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    if (!taken.has(id)) return id;
  }
}

export function blankCell(kind: "code" | "markdown" | "raw", id: string | undefined): NbCell {
  const identity = id === undefined ? {} : { id };
  return kind === "code"
    ? {
        cell_type: "code",
        execution_count: null,
        ...identity,
        metadata: {},
        outputs: [],
        source: [],
      }
    : { cell_type: kind, ...identity, metadata: {}, source: [] };
}
