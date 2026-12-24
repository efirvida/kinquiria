/**
 * Rows of a delimited text by range, whatever its size (ADR-0072 decision 9). The file is walked once to note where every
 * `STEP`-th record begins; a range then reads only the bytes it needs. One file is remembered: the one being looked at.
 */
import { open } from "node:fs/promises";
import { decodeText, parseCsv, SNIFF_BYTES, type TextEncoding } from "@kinquiria/formats";

const STEP = 500;
const QUOTE = 0x22;
const LF = 0x0a;
const CR = 0x0d;
const BOM = [0xef, 0xbb, 0xbf];

export interface RowIndex {
  readonly columns: readonly string[];
  readonly totalRows: number;
  /** Where data row `STEP * n` starts, in bytes; the last entry is the end of the file. */
  readonly starts: readonly number[];
  /** How the file is written, by its head: a stretch of rows alone does not tell. */
  readonly encoding: TextEncoding;
}

/** A stretch of the file; bytes that are not in the encoding of its head are shown as UTF-8 shows them. */
const textOf = (bytes: Buffer, encoding: TextEncoding): string =>
  encoding === "latin1" ? new TextDecoder("windows-1252").decode(bytes) : bytes.toString("utf8");

/** Where every record starts, blank lines left out as `parseCsv` leaves them out; quotes count, so a line inside one does not. */
export async function indexRows(path: string, delimiter: string): Promise<RowIndex> {
  const handle = await open(path, "r");
  try {
    const { size } = await handle.stat();
    const starts: number[] = [];
    let records = 0;
    let headerEnd = size;
    const separator = delimiter.charCodeAt(0);
    let at = 0;
    let start = 0;
    let blank = true;
    // The states of `parseCsvDocument`: a quote opens a quoted cell only where the cell is still empty, and two are one.
    let quoted = false;
    let closed = false;
    let empty = true;
    const close = (end: number) => {
      if (!blank) {
        // Record 0 is the header.
        if (records === 0) headerEnd = end;
        else if ((records - 1) % STEP === 0) starts.push(start);
        records++;
      }
      blank = true;
      empty = true;
    };
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      for (const byte of chunk as Buffer) {
        const here = at++;
        if (here < 3 && byte === BOM[here]) continue;
        const doubled = closed && byte === QUOTE;
        closed = false;
        if (quoted) {
          if (byte === QUOTE) {
            quoted = false;
            closed = true;
          } else empty = false;
          continue;
        }
        if (byte === LF || byte === CR) {
          close(here);
          continue;
        }
        if (blank) {
          blank = false;
          start = here;
        }
        if (doubled) {
          quoted = true;
          empty = false;
        } else if (byte === separator) empty = true;
        else if (byte === QUOTE && empty) quoted = true;
        else empty = false;
      }
    }
    close(size);
    starts.push(size);
    const head = Buffer.alloc(Math.max(headerEnd, Math.min(size, SNIFF_BYTES)));
    await handle.read(head, 0, head.length, 0);
    const encoding = decodeText(head, true)?.encoding ?? "utf-8";
    return {
      encoding,
      columns: parseCsv(textOf(head.subarray(0, headerEnd), encoding), delimiter)[0] ?? [],
      totalRows: Math.max(records - 1, 0),
      starts,
    };
  } finally {
    await handle.close();
  }
}

/** Data rows `from` to `from + count`, each as wide as the header. */
export async function readRows(
  path: string,
  index: RowIndex,
  delimiter: string,
  from: number,
  count: number,
): Promise<string[][]> {
  const last = Math.min(from + count, index.totalRows);
  if (from >= last) return [];
  const block = Math.floor(from / STEP);
  const begin = index.starts[block] as number;
  const end = index.starts[Math.min(Math.ceil(last / STEP), index.starts.length - 1)] as number;
  const handle = await open(path, "r");
  try {
    const bytes = Buffer.alloc(end - begin);
    await handle.read(bytes, 0, bytes.length, begin);
    return parseCsv(textOf(bytes, index.encoding), delimiter)
      .slice(from - block * STEP, last - block * STEP)
      .map((row) => index.columns.map((_, column) => row[column] ?? ""));
  } finally {
    await handle.close();
  }
}
