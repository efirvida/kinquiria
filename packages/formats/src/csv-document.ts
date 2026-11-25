/**
 * A CSV document that remembers where every cell is (ADR-0060 principle 5: untouched content is
 * never rewritten). The text is the truth; the parse is an index over it. Offsets are UTF-16 code
 * unit offsets into the original string, BOM included, so a range always slices the text it came
 * from. A cell's range covers its quotes. Blank lines are not records, but they are kept, so the
 * document serialises back to exactly the bytes it was read from.
 */

export interface CsvCell {
  /** Offsets into the original text; the range includes the cell's quotes. */
  readonly start: number;
  readonly end: number;
  /** The unquoted, unescaped value. */
  readonly value: string;
  /** The cell was written between quotes. */
  readonly quoted: boolean;
}

export interface CsvLine {
  readonly cells: readonly CsvCell[];
  /** The line ending that follows: `\n`, `\r\n`, `\r`, or "" at the end of the input. */
  readonly eol: string;
}

export interface CsvDocument {
  readonly text: string;
  readonly delimiter: string;
  readonly bom: boolean;
  /** Every line, blank ones included (a blank line has no cells). */
  readonly lines: readonly CsvLine[];
  /** The lines that are records, in order: record 0 is the header. */
  readonly records: readonly CsvLine[];
}

export interface CellEdit {
  /** Record index, 0 being the header row. */
  readonly row: number;
  readonly col: number;
  readonly value: string;
}

/** The reader is forgiving where real exports are not clean: see `csv.ts`. */
export function parseCsvDocument(text: string, delimiter = ","): CsvDocument {
  const bom = text.charCodeAt(0) === 0xfeff;
  const lines: CsvLine[] = [];
  let cells: CsvCell[] = [];
  let value = "";
  let start = bom ? 1 : 0;
  let quoted = false;
  let wasQuoted = false;
  let touched = false;

  const endCell = (end: number) => {
    cells.push({ start, end, value, quoted: wasQuoted });
    value = "";
    wasQuoted = false;
  };
  const endLine = (end: number, eol: string) => {
    // A line with no characters at all is not a record.
    if (touched) {
      endCell(end);
      lines.push({ cells, eol });
    } else lines.push({ cells: [], eol });
    cells = [];
    value = "";
    wasQuoted = false;
    touched = false;
  };

  for (let i = bom ? 1 : 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (quoted) {
      if (ch !== '"') value += ch;
      else if (text[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && value === "") {
      quoted = true;
      wasQuoted = true;
      touched = true;
    } else if (ch === delimiter) {
      touched = true;
      endCell(i);
      start = i + 1;
    } else if (ch === "\r" || ch === "\n") {
      const eol = ch === "\r" && text[i + 1] === "\n" ? "\r\n" : ch;
      endLine(i, eol);
      i += eol.length - 1;
      start = i + 1;
    } else {
      value += ch;
      touched = true;
    }
  }
  // The input's last line has no ending; an empty tail after a final newline is not a line.
  if (touched) endLine(text.length, "");
  return {
    text,
    delimiter,
    bom,
    lines,
    records: lines.filter((line) => line.cells.length > 0),
  };
}

/** Rebuilds the text from the document's own pieces: the same bytes that were read. */
export function serializeCsvDocument(doc: CsvDocument): string {
  let out = doc.bom ? "﻿" : "";
  for (const line of doc.lines)
    out +=
      line.cells.map((cell) => doc.text.slice(cell.start, cell.end)).join(doc.delimiter) + line.eol;
  return out;
}

/** A value as it is written in a cell: quoted only when the format needs it, or the cell already was. */
export function encodeCsvCell(value: string, delimiter: string, forceQuote = false): string {
  const needs =
    forceQuote ||
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes("\n") ||
    value.includes("\r");
  return needs ? `"${value.replaceAll('"', '""')}"` : value;
}

/**
 * Rewrites only the edited cells. Everything else (other cells, their quoting, line endings,
 * blank lines, the BOM) is the original bytes. A cell past the end of a ragged row appends the
 * cells it needs. Rows are record indexes; a row that does not exist is refused.
 */
export function applyCellEdits(text: string, edits: readonly CellEdit[], delimiter = ","): string {
  if (edits.length === 0) return text;
  const doc = parseCsvDocument(text, delimiter);
  const seen = new Set<string>();
  const splices: { start: number; end: number; insert: string }[] = [];
  for (const edit of edits) {
    if (!Number.isInteger(edit.row) || !Number.isInteger(edit.col) || edit.row < 0 || edit.col < 0)
      throw new RangeError("a cell edit needs a row and a column that are whole numbers from 0");
    const key = `${edit.row},${edit.col}`;
    if (seen.has(key)) throw new RangeError(`cell ${key} is edited twice`);
    seen.add(key);
    const record = doc.records[edit.row];
    if (record === undefined) throw new RangeError(`row ${edit.row} does not exist`);
    const cell = record.cells[edit.col];
    if (cell !== undefined) {
      splices.push({
        start: cell.start,
        end: cell.end,
        insert: encodeCsvCell(edit.value, delimiter, cell.quoted),
      });
      continue;
    }
    const last = record.cells[record.cells.length - 1] as CsvCell;
    const padding = delimiter.repeat(edit.col - record.cells.length + 1);
    splices.push({
      start: last.end,
      end: last.end,
      insert: padding + encodeCsvCell(edit.value, delimiter),
    });
  }
  // Two cells never overlap, but two appends to one row can share a position: keep their order.
  const ordered = splices
    .map((splice, index) => ({ splice, index }))
    .sort((a, b) => a.splice.start - b.splice.start || a.index - b.index);
  let out = "";
  let at = 0;
  for (const { splice } of ordered) {
    out += text.slice(at, splice.start) + splice.insert;
    at = splice.end;
  }
  return out + text.slice(at);
}
