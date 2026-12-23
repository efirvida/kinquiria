/** A table output read from the HTML a notebook stores (pandas writes one for a DataFrame): its text and nothing else. */
export interface TableData {
  /** The column headers, the first usually empty (the index column). */
  head: string[];
  rows: { header: string | undefined; cells: string[] }[];
  /** Columns whose values are all numbers, drawn right-aligned like the mockup's. */
  numeric: boolean[];
}

/** The most rows drawn; the rest of a long table is said, not drawn. */
export const MAX_ROWS = 500;

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;

/**
 * The HTML with no style in it: pandas writes `style="text-align: right;"` on its rows, and even a detached parse of an
 * inline style is reported by the page's content security policy. Only the text of the cells is ever kept.
 */
export function withoutStyles(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style\s*>/gi, "")
    .replace(/\sstyle\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

const parseHtml = (html: string): Document =>
  new DOMParser().parseFromString(withoutStyles(html), "text/html");

const textOf = (cell: Element): string => (cell.textContent ?? "").replace(/\s+/g, " ").trim();

/**
 * The first table of an HTML string, as data. The HTML is parsed into a detached document (nothing
 * in it runs or loads) and only the text of its cells is kept; no markup is ever inserted.
 */
export function tableOf(
  html: string,
  parse: (html: string) => Document = parseHtml,
): TableData | undefined {
  const table = parse(html).querySelector("table");
  if (table === null) return undefined;
  const head = table.tHead?.rows[0] ? Array.from(table.tHead.rows[0].cells, textOf) : [];
  const rows = Array.from(table.tBodies).flatMap((body) =>
    Array.from(body.rows, (row) => {
      const cells = Array.from(row.cells);
      const first = cells[0];
      const header = first?.tagName === "TH" ? textOf(first) : undefined;
      return {
        header,
        cells: (header === undefined ? cells : cells.slice(1)).map(textOf),
      };
    }),
  );
  if (head.length === 0 && rows.length === 0) return undefined;
  return { head, rows, numeric: numericColumns(rows.map((row) => row.cells)) };
}

/** Which columns hold only numbers, so they are drawn to the right. */
export function numericColumns(rows: readonly (readonly string[])[]): boolean[] {
  const width = Math.max(...rows.map((row) => row.length), 0);
  return Array.from({ length: width }, (_, at) =>
    rows.every((row) => {
      const value = row[at];
      return value !== undefined && NUMBER.test(value);
    }),
  );
}
