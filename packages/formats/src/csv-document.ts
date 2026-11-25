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

interface Splice {
  readonly start: number;
  readonly end: number;
  readonly insert: string;
}

/** Applies splices that do not overlap, in text order; two at one position keep their order. */
function splice(text: string, splices: readonly Splice[]): string {
  const ordered = splices
    .map((one, index) => ({ one, index }))
    .sort((a, b) => a.one.start - b.one.start || a.index - b.index);
  let out = "";
  let at = 0;
  for (const { one } of ordered) {
    out += text.slice(at, one.start) + one.insert;
    at = one.end;
  }
  return out + text.slice(at);
}

/** The line ending the document mostly uses: the first one it has, or a line feed. */
function eolOf(doc: CsvDocument): string {
  return doc.lines.find((line) => line.eol !== "")?.eol ?? "\n";
}

/** The line (index into `doc.lines`) of a record. */
function lineOfRecord(doc: CsvDocument, row: number): number {
  const record = doc.records[row];
  if (record === undefined) throw new RangeError(`row ${row} does not exist`);
  return doc.lines.indexOf(record);
}

/** The offset where a line starts: its first cell's start, or after the previous line for a blank one. */
function lineStart(doc: CsvDocument, index: number): number {
  let at = doc.bom ? 1 : 0;
  for (let i = 0; i < index; i++) {
    const line = doc.lines[i] as CsvLine;
    const last = line.cells[line.cells.length - 1];
    at = (last === undefined ? at : last.end) + line.eol.length;
  }
  return at;
}

/** The end of a line, its ending included. */
function lineEnd(doc: CsvDocument, index: number): number {
  const line = doc.lines[index] as CsvLine;
  const last = line.cells[line.cells.length - 1];
  return (last === undefined ? lineStart(doc, index) : last.end) + line.eol.length;
}

/**
 * Adds an empty record after record `after` (0 is the header, so the first data row is `after = 0`), with as many
 * empty cells as the header has columns. Only the new line is written; every other byte is the original.
 */
export function insertRow(text: string, after: number, delimiter = ","): string {
  const doc = parseCsvDocument(text, delimiter);
  const index = lineOfRecord(doc, after);
  const line = doc.lines[index] as CsvLine;
  const columns = (doc.records[0] as CsvLine).cells.length;
  const blank = delimiter.repeat(columns - 1);
  const eol = eolOf(doc);
  const end = lineEnd(doc, index);
  // The last line has no ending: it takes one, and the new line, the last now, takes none.
  if (line.eol === "") return splice(text, [{ start: end, end, insert: eol + blank }]);
  return splice(text, [{ start: end, end, insert: blank + eol }]);
}

/** Removes data record `row` (the header, record 0, is not a row that can be removed). */
export function deleteRow(text: string, row: number, delimiter = ","): string {
  if (row < 1) throw new RangeError("the header row cannot be deleted");
  const doc = parseCsvDocument(text, delimiter);
  const index = lineOfRecord(doc, row);
  const line = doc.lines[index] as CsvLine;
  const start = lineStart(doc, index);
  const end = lineEnd(doc, index);
  // The last line has no ending: the line before gives up its own, so the file ends as it did.
  if (line.eol === "" && index > 0) {
    const before = doc.lines[index - 1] as CsvLine;
    return splice(text, [{ start: start - before.eol.length, end, insert: "" }]);
  }
  return splice(text, [{ start, end, insert: "" }]);
}

/**
 * Adds a column after column `after` (-1 puts it first): `name` in the header and an empty cell in every other record.
 * A ragged row shorter than the place gets the cells it lacks.
 */
export function insertColumn(text: string, after: number, name: string, delimiter = ","): string {
  if (!Number.isInteger(after) || after < -1)
    throw new RangeError("a column is a whole number from -1");
  const doc = parseCsvDocument(text, delimiter);
  const splices: Splice[] = [];
  doc.records.forEach((record, row) => {
    const value = row === 0 ? encodeCsvCell(name, delimiter) : "";
    const at = after + 1;
    const cell = record.cells[at];
    if (cell !== undefined)
      splices.push({ start: cell.start, end: cell.start, insert: value + delimiter });
    else {
      const last = record.cells[record.cells.length - 1] as CsvCell;
      splices.push({
        start: last.end,
        end: last.end,
        insert: delimiter.repeat(at - record.cells.length + 1) + value,
      });
    }
  });
  return splice(text, splices);
}

/** Removes column `col` from every record that has it. The last column of a table is not removed. */
export function deleteColumn(text: string, col: number, delimiter = ","): string {
  const doc = parseCsvDocument(text, delimiter);
  const width = (doc.records[0] as CsvLine).cells.length;
  if (!Number.isInteger(col) || col < 0 || col >= width)
    throw new RangeError(`column ${col} does not exist`);
  if (width === 1) throw new RangeError("the only column of a table cannot be deleted");
  const splices: Splice[] = [];
  for (const record of doc.records) {
    const cell = record.cells[col];
    if (cell === undefined) continue;
    const next = record.cells[col + 1];
    if (next !== undefined) splices.push({ start: cell.start, end: next.start, insert: "" });
    else {
      const before = record.cells[col - 1] as CsvCell;
      splices.push({ start: before.end, end: cell.end, insert: "" });
    }
  }
  return splice(text, splices);
}
