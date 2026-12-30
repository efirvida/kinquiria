/** The HTML that other programs put in the clipboard, made what a page of Markdown can take. */

const BLOCKS = "p, div, ul, ol, li, h1, h2, h3, h4, h5, h6, blockquote, pre";

/** A cell of Markdown is one line: its paragraphs are parted by breaks. */
function cellInline(cell: Element, doc: Document): void {
  for (const inner of cell.querySelectorAll("table"))
    inner.replaceWith(doc.createTextNode(inner.textContent ?? ""));
  for (let block = cell.querySelector(BLOCKS); block; block = cell.querySelector(BLOCKS)) {
    const follows =
      block.nextElementSibling !== null || (block.nextSibling?.textContent ?? "").trim() !== "";
    block.replaceWith(...block.childNodes, ...(follows ? [doc.createElement("br")] : []));
  }
  while (
    cell.lastElementChild?.tagName === "BR" &&
    !cell.lastElementChild.nextSibling?.textContent?.trim()
  )
    cell.lastElementChild.replaceWith("");
}

/** Every row has a cell for each column: a cell over several has its words in the first, and the others are empty. */
function squared(table: HTMLTableElement, doc: Document): void {
  const taken = new Set<string>();
  const rows = [...table.rows];
  let wide = 0;
  rows.forEach((row, down) => {
    let column = 0;
    for (const cell of [...row.cells]) {
      while (taken.has(`${down}.${column}`)) {
        row.insertBefore(doc.createElement("td"), cell);
        column++;
      }
      const [over, across] = [
        Math.min(cell.rowSpan || rows.length - down, rows.length - down),
        Math.min(cell.colSpan, 100),
      ];
      for (let i = 0; i < over; i++)
        for (let j = 0; j < across; j++) if (i > 0) taken.add(`${down + i}.${column + j}`);
      for (let j = 1; j < across; j++) cell.after(doc.createElement("td"));
      cell.removeAttribute("rowspan");
      cell.removeAttribute("colspan");
      column += across;
    }
    while (taken.has(`${down}.${column}`)) {
      row.append(doc.createElement("td"));
      column++;
    }
    wide = Math.max(wide, column);
  });
  for (const row of rows) while (row.cells.length < wide) row.append(doc.createElement("td"));
}

export function pastedHtml(html: string): string {
  if (!/<table/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const cell of doc.querySelectorAll("td, th")) cellInline(cell, doc);
  for (const table of doc.querySelectorAll("table")) squared(table, doc);
  return doc.body.innerHTML;
}
