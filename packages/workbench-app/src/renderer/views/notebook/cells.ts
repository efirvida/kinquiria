import type { NbCell, NbOutput, Notebook, Row } from "./types";

export const textOf = (cell: { readonly source: string | readonly string[] }): string =>
  typeof cell.source === "string" ? cell.source : cell.source.join("");

/** The lines Jupyter stores a source as: each keeps its line break, the last has none. */
export const linesOf = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+/g) ?? [];

/** The cell with this text; the very same cell when nothing changed, so that undoing an edit leaves nothing unsaved. */
export function withText(cell: NbCell, text: string): NbCell {
  return textOf(cell) === text ? cell : { ...cell, source: linesOf(text) };
}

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

export function blankCell(kind: "code" | "markdown", id: string | undefined): NbCell {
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
    : { cell_type: "markdown", ...identity, metadata: {}, source: [] };
}
