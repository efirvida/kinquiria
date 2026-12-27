import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { copyText } from "../../ui/clipboard";
import {
  addColumn,
  addRows,
  copyColumn,
  copyRow,
  type Delimiter,
  dropDuplicateRows,
  removeColumns,
  removeRows,
  setCells,
  shiftColumn,
  trim,
  withDelimiter,
  withEol,
} from "./edit";
import { fromTsv, type Sort, toTsv } from "./sheet";
import { boxOf, type Sheet } from "./useSheet";
import { afterDelete, afterInsert, afterMove, NO_VIEW } from "./view";

type Change = { row: number; col: number; value: string };
const span = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, at) => from + at);

/**
 * What can be done to a table, for its menus and its keys. Every change is one operation of `@kinquiria/formats` on the
 * file's text, which rewrites only the bytes it touches; how the table is looked at never reaches the file.
 */
export function useCommands(
  sheet: Sheet,
  say: (text: string) => void,
  /** A column took another name. */
  renamed: (from: string, to: string) => void = () => {},
) {
  const { t } = useLingui();
  const { edit, view, setView, write, order, cols, columns, rows, cell, selection, setSelection } =
    sheet;
  const box = boxOf(selection);
  const put = (row: number, col: number, height = 1, width = 1) =>
    setSelection({
      from: { row, col },
      at: { row: row + height - 1, col: col + width - 1 },
    });
  /** The rows and the columns of the file that are selected. */
  const fileRows = () => span(box.r0, box.r1).flatMap((row) => order[row] ?? []);
  const fileCols = () => span(box.c0, box.c1).flatMap((col) => cols[col] ?? []);
  const writeCells = (changes: readonly Change[]) => {
    if (edit !== undefined && changes.length > 0)
      write(setCells(edit.text, edit.delimiter, changes));
  };
  /** One change for each selected cell whose value is not `next` already. */
  const changes = (next: (row: number, col: number) => string): Change[] =>
    span(box.r0, box.r1).flatMap((row) =>
      span(box.c0, box.c1).flatMap((col) => {
        const value = next(row, col);
        const [r, c] = [order[row], cols[col]];
        return r === undefined || c === undefined || cell(row, col) === value
          ? []
          : [{ row: r, col: c, value }];
      }),
    );
  const text = () =>
    toTsv(span(box.r0, box.r1).map((row) => span(box.c0, box.c1).map((col) => cell(row, col))));

  const clear = () => writeCells(changes(() => ""));
  /** One value into a range fills it; rows past the last are added, unless the rows are ordered or filtered. */
  const pasteText = (pasted: string) => {
    if (edit === undefined || pasted === "") return;
    const cells = fromTsv(pasted);
    const width = Math.max(...cells.map((row) => row.length));
    const only = cells.length === 1 && width === 1 ? cells[0]?.[0] : undefined;
    if (only !== undefined && (box.r1 > box.r0 || box.c1 > box.c0))
      return writeCells(changes(() => only));
    const whole = view.sorts.length === 0 && Object.keys(view.filters).length === 0;
    const more = whole ? Math.max(0, box.r0 + cells.length - order.length) : 0;
    const base = more > 0 ? addRows(edit.text, edit.delimiter, rows.length - 1, more) : edit.text;
    const made: Change[] = cells.flatMap((row, dy) =>
      row.flatMap((value, dx) => {
        const at = box.r0 + dy;
        const file =
          at < order.length ? order[at] : whole ? rows.length + at - order.length : undefined;
        const col = cols[box.c0 + dx];
        return file === undefined || col === undefined ? [] : [{ row: file, col, value }];
      }),
    );
    write(setCells(base, edit.delimiter, made));
    put(
      box.r0,
      box.c0,
      whole ? cells.length : Math.min(cells.length, order.length - box.r0),
      Math.min(width, cols.length - box.c0),
    );
  };

  const insertRow = (below: boolean) => {
    if (edit === undefined) return;
    const after = below ? (order[box.r1] ?? rows.length - 1) : (order[box.r0] ?? 0) - 1;
    write(addRows(edit.text, edit.delimiter, after, 1));
    if (view.sorts.length === 0) put(below && order.length > 0 ? box.r1 + 1 : box.r0, box.c0);
  };
  const insertColumn = (right: boolean) => {
    if (edit === undefined) return;
    const at = right ? (cols[box.c1] ?? columns.length - 1) + 1 : (cols[box.c0] ?? 0);
    write(addColumn(edit.text, edit.delimiter, at - 1, columns), afterInsert(view, at));
    put(selection.at.row, right ? box.c1 + 1 : box.c0);
  };
  const deleteColumns = () => {
    const gone = fileCols();
    if (edit === undefined || gone.length >= columns.length) return;
    write(removeColumns(edit.text, edit.delimiter, gone), afterDelete(view, gone));
    put(selection.at.row, Math.max(0, Math.min(box.c0, cols.length - gone.length - 1)));
  };
  const moveColumn = (by: -1 | 1) => {
    // Over the next column shown: past a hidden one, not under it.
    const from = cols[box.c0];
    const to = cols[box.c0 + by];
    if (edit === undefined || from === undefined || to === undefined) return;
    write(shiftColumn(edit.text, edit.delimiter, from, to), afterMove(view, from, to));
    put(selection.at.row, box.c0 + by);
  };

  return {
    canEdit: edit !== undefined,
    /** Writes a cell; row -1 is the name of a column. */
    setCell: (row: number, col: number, value: string) => {
      const file = row === -1 ? -1 : order[row];
      const column = cols[col];
      if (edit !== undefined && file !== undefined && column !== undefined)
        write(setCells(edit.text, edit.delimiter, [{ row: file, col: column, value }]));
      if (row === -1 && edit !== undefined && column !== undefined)
        renamed((columns[column] ?? "").trim(), value.trim());
    },
    text,
    copy: () => void copyText(text()),
    cut: () => {
      void copyText(text());
      clear();
    },
    pasteText,
    /** From a menu, which has no paste event to read. */
    paste: () =>
      void navigator.clipboard
        ?.readText()
        .then(pasteText)
        .catch(() => undefined),
    clear,
    fillDown: () => writeCells(changes((_, col) => cell(box.r0, col))),
    fillRight: () => writeCells(changes((row) => cell(row, box.c0))),
    selectAll: () => {
      if (order.length > 0) put(0, 0, order.length, cols.length);
    },
    insertRow,
    insertColumn,
    duplicateRows: () => {
      if (edit === undefined) return;
      // From the last to the first, so that each copy lands under its own row.
      write(
        fileRows()
          .sort((a, b) => b - a)
          .reduce((now, row) => copyRow(now, edit.delimiter, row), edit.text),
      );
    },
    deleteRows: () => {
      if (edit === undefined) return;
      const gone = fileRows();
      write(removeRows(edit.text, edit.delimiter, gone));
      put(Math.max(0, Math.min(box.r0, order.length - gone.length - 1)), box.c0);
    },
    deleteColumns,
    duplicateColumn: () => {
      const col = cols[box.c0];
      if (edit === undefined || col === undefined) return;
      write(copyColumn(edit.text, edit.delimiter, col), afterInsert(view, col + 1));
      put(selection.at.row, box.c0 + 1);
    },
    moveColumn,
    hideColumns: () => {
      const gone = fileCols();
      if (gone.length >= cols.length) return;
      setView({ ...view, hidden: [...view.hidden, ...gone] });
      put(selection.at.row, Math.min(box.c0, cols.length - gone.length - 1));
    },
    orderBy: (col: number, dir: Sort["dir"], then: boolean) => {
      const others = view.sorts.filter((sort) => sort.col !== col);
      setView({ ...view, sorts: then ? [...others, { col, dir }] : [{ col, dir }] });
    },
    showHidden: () => setView({ ...view, hidden: [] }),
    clearView: () => setView({ ...view, sorts: NO_VIEW.sorts, filters: NO_VIEW.filters }),
    /** What the foot's button does: every row and every column, in the order they have. */
    showAll: () => setView({ ...view, hidden: [], filters: NO_VIEW.filters }),
    freeze: () => setView({ ...view, frozen: view.frozen === box.c1 + 1 ? 0 : box.c1 + 1 }),
    isFrozenHere: view.frozen > 0 && view.frozen === box.c1 + 1,
    toggleHeader: () => setView({ ...view, loose: !view.loose }),
    undo: () => {
      if (sheet.undo()) say(t`Undone`);
    },
    redo: () => {
      if (sheet.redo()) say(t`Done again`);
    },
    removeRepeated: () => {
      if (edit === undefined) return;
      const { text: next, removed } = dropDuplicateRows(edit.text, edit.delimiter);
      write(next);
      say(
        removed === 0
          ? t`No repeated rows`
          : t`${plural(removed, { one: "# repeated row removed", other: "# repeated rows removed" })}`,
      );
    },
    trim: () => {
      if (edit === undefined) return;
      const next = trim(edit.text, edit.delimiter);
      say(next === edit.text ? t`No spaces to remove` : t`Spaces removed`);
      write(next);
    },
    setDelimiter: (delimiter: Delimiter) => {
      if (edit !== undefined && edit.delimiter !== delimiter)
        write(withDelimiter(edit.text, edit.delimiter, delimiter));
    },
    setEol: (eol: "LF" | "CRLF") => {
      if (edit !== undefined) write(withEol(edit.text, eol));
    },
    replace: (made: readonly Change[]) => {
      writeCells(made);
      say(t`${plural(made.length, { one: "# replaced", other: "# replaced" })}`);
    },
  };
}
export type Commands = ReturnType<typeof useCommands>;
