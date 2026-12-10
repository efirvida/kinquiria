import { type ColumnProfile, describeColumns } from "@kinquiria/formats";
import jspreadsheet from "jspreadsheet-ce";
import "jsuites/dist/jsuites.css";
import "jspreadsheet-ce/dist/jspreadsheet.css";
import "jspreadsheet-ce/dist/jspreadsheet.themes.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import type { LegacyRead } from "../shared/legacyRead";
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
  shiftRow,
  trim,
  withDelimiter,
} from "./edit";
import { FindBar, type FindState } from "./FindBar";
import { keepCornerUnselectable, withoutInlineHandlers } from "./noInlineHandlers";
import {
  compileFind,
  findCells,
  fromTsv,
  replaceValue,
  type Sort,
  toTsv,
  typeOf,
  viewRows,
} from "./sheet";
import { afterDelete, afterInsert, afterMove, NO_VIEW, type View } from "./view";

type Worksheet = jspreadsheet.WorksheetInstance;
type Item = jspreadsheet.ContextMenuItem;

/** What the table draws: the same whether the rows come from the buffer (editable) or from the server's read (above the edit limit). */
export type TableContent = Pick<
  Extract<LegacyRead, { kind: "csv" }>,
  "columns" | "rows" | "summary" | "totalRows"
>;

/** The shared buffer the table edits: every change is a new text for it (the host saves it). Absent, the table is only read. */
export interface TableEdit {
  readonly text: string;
  readonly delimiter: Delimiter;
  setText(text: string): void;
}

const ROW_HEIGHT = 30;
const DEFAULT_WIDTH = 120;
const MIN_WIDTH = 48;
const HISTORY = 100;
/** Above this many rows the grid draws only the rows in view, and the foot says so. */
const ON_DEMAND = 40;

interface Snapshot {
  readonly text: string;
  readonly view: View;
}

type Pending = { fileRow?: number; gridRow?: number; col: number; rows?: number; cols?: number };

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The sorts after `col` was chosen: alone, or as the next key. */
function sortsAfter(
  sorts: readonly Sort[],
  col: number,
  dir: "asc" | "desc",
  add: boolean,
): Sort[] {
  const others = sorts.filter((sort) => sort.col !== col);
  return add ? [...others, { col, dir }] : [{ col, dir }];
}

/**
 * The table of a CSV or TSV (ADR-0060 U3, "CSV table: Jspreadsheet CE"). The grid is Jspreadsheet CE: it gives the
 * selection, the editor, the clipboard, the fill handle, the resize, the filters and the keys. **The file's text stays the
 * truth**: the grid is built from it, and every change the grid reports is turned into an operation of
 * `@kinquiria/formats` on that text (which rewrites only the bytes it touches), never the grid's array written back.
 * Sorting, hidden columns, widths and the frozen columns are a view and never reach the file.
 */
export function CsvTable({
  name,
  content,
  query,
  edit,
}: {
  name: string;
  content: TableContent;
  query: string;
  edit?: TableEdit | undefined;
}) {
  const { columns, rows, summary } = content;
  const [view, setView] = useState<View>(NO_VIEW);
  const [gen, setGen] = useState(0);
  const [note, setNote] = useState("");
  const [window_, setWindow] = useState({ first: 1, last: 0 });
  const [grid, setGrid] = useState({ head: 50, widths: [] as number[] });
  const [find, setFind] = useState<FindState & { open: boolean; at: number }>({
    open: false,
    at: 0,
    query: "",
    replacement: "",
    matchCase: false,
    wholeCell: false,
    regex: false,
  });
  const [findFocus, setFindFocus] = useState<{ n: number; field: "find" | "replace" }>({
    n: 0,
    field: "find",
  });
  const host = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState<{
    col: number;
    left: number;
    top: number;
    width: number;
    height: number;
    value: string;
  }>();
  const sheet = useRef<Worksheet>(undefined);
  const selection = useRef<[number, number, number, number]>([0, 0, 0, 0]);
  const pending = useRef<Pending>(undefined);

  // ---------- What the grid shows: the rows in the order of the sorts ----------
  const profile = useMemo(() => describeColumns(columns, rows), [columns, rows]);
  const types = useMemo(
    () => columns.map((_, col) => typeOf(rows.map((row) => row[col] ?? ""))),
    [columns, rows],
  );
  const order = useMemo(() => viewRows(rows, types, view.sorts), [rows, types, view.sorts]);
  const numeric = (col: number): boolean =>
    profile[col]?.kind === "int" || profile[col]?.kind === "float";
  const shownCols = useMemo(
    () => columns.map((_, col) => col).filter((col) => !view.hidden.includes(col)),
    [columns, view.hidden],
  );

  // The latest of everything the grid's events read: the grid is built once per `gen`, its callbacks live longer.
  const latest = useRef({ edit, rows, columns, order, view, shownCols });
  latest.current = { edit, rows, columns, order, view, shownCols };

  // ---------- History: the text and the view before each change; the grid's own is not used, so undo agrees with Save ----------
  const past = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const written = useRef(edit?.text);
  const text = edit?.text;
  useEffect(() => {
    // The text changed under the table (Text mode, a reload): what undo remembers no longer fits it, and the grid is rebuilt.
    if (text !== written.current) {
      past.current = [];
      future.current = [];
      written.current = text;
      setGen((n) => n + 1);
    }
  }, [text]);

  /** A change to the file: a new text, with the view that goes with it; the grid is rebuilt from it unless it already shows it. */
  const apply = (
    next: string,
    options: { view?: View; rebuild?: boolean; select?: Pending } = {},
  ) => {
    const { edit: now, view: was } = latest.current;
    if (now === undefined) return;
    if (next !== now.text) {
      past.current = [...past.current.slice(-(HISTORY - 1)), { text: now.text, view: was }];
      future.current = [];
      written.current = next;
      now.setText(next);
    }
    if (options.view !== undefined) setView(options.view);
    if (options.rebuild !== false) {
      pending.current = options.select;
      setGen((n) => n + 1);
    }
  };
  /** A change of how the table is looked at: nothing is written. */
  const changeView = (next: View, select?: Pending) => {
    setView(next);
    pending.current = select;
    setGen((n) => n + 1);
  };
  const restore = (from: Snapshot[], to: Snapshot[]) => {
    const snapshot = from.pop();
    const { edit: now, view: was } = latest.current;
    if (snapshot === undefined || now === undefined) return;
    to.push({ text: now.text, view: was });
    written.current = snapshot.text;
    setView(snapshot.view);
    now.setText(snapshot.text);
    setGen((n) => n + 1);
  };
  const undo = () => restore(past.current, future.current);
  const redo = () => restore(future.current, past.current);

  // ---------- The selection, in the grid's coordinates (row of the order shown, column of the file) ----------
  const range = () => {
    const [x1, y1, x2, y2] = selection.current;
    return {
      c0: Math.min(x1, x2),
      c1: Math.max(x1, x2),
      r0: Math.min(y1, y2),
      r1: Math.max(y1, y2),
    };
  };
  const fileRows = (r0: number, r1: number): number[] =>
    Array.from({ length: r1 - r0 + 1 }, (_, i) => latest.current.order[r0 + i] ?? r0 + i);
  const cellText = (y: number, x: number): string =>
    latest.current.rows[latest.current.order[y] ?? y]?.[x] ?? "";

  const clearRange = () => {
    const { edit: now } = latest.current;
    if (now === undefined) return;
    const { c0, c1, r0, r1 } = range();
    const edits: { row: number; col: number; value: string }[] = [];
    for (let y = r0; y <= r1; y++)
      for (let x = c0; x <= c1; x++)
        if (cellText(y, x) !== "")
          edits.push({ row: latest.current.order[y] ?? y, col: x, value: "" });
    if (edits.length > 0) apply(setCells(now.text, now.delimiter, edits), { select: here() });
  };
  const fill = (direction: "down" | "right") => {
    const { edit: now } = latest.current;
    if (now === undefined) return;
    const { c0, c1, r0, r1 } = range();
    const edits: { row: number; col: number; value: string }[] = [];
    for (let y = r0; y <= r1; y++)
      for (let x = c0; x <= c1; x++) {
        if ((direction === "down" && y === r0) || (direction === "right" && x === c0)) continue;
        const from = direction === "down" ? cellText(r0, x) : cellText(y, c0);
        if (cellText(y, x) !== from)
          edits.push({ row: latest.current.order[y] ?? y, col: x, value: from });
      }
    if (edits.length > 0) apply(setCells(now.text, now.delimiter, edits), { select: here() });
  };
  /** Where the selection is, to put it back when the grid is rebuilt. */
  const here = (): Pending => {
    const { c0, c1, r0, r1 } = range();
    return { gridRow: r0, col: c0, rows: r1 - r0 + 1, cols: c1 - c0 + 1 };
  };
  const copyRange = () => {
    const { c0, c1, r0, r1 } = range();
    const cells = Array.from({ length: r1 - r0 + 1 }, (_, dy) =>
      Array.from({ length: c1 - c0 + 1 }, (_, dx) => cellText(r0 + dy, c0 + dx)),
    );
    void navigator.clipboard.writeText(toTsv(cells));
  };
  /** Cells pasted at the selection; one value into a range fills it; rows past the end are added when no sort is on. */
  const pasteGrid = (cells: string[][]) => {
    const { edit: now, order: shown, rows: all } = latest.current;
    if (now === undefined) return;
    const { c0, c1, r0, r1 } = range();
    const height = cells.length;
    const width = Math.max(...cells.map((row) => row.length));
    const fillRange = height === 1 && width === 1 && (r1 > r0 || c1 > c0);
    const rowsToWrite = fillRange ? r1 - r0 + 1 : height;
    const colsToWrite = fillRange ? c1 - c0 + 1 : width;
    const sorted = latest.current.view.sorts.length > 0;
    let next = now.text;
    const missing = r0 + rowsToWrite - shown.length;
    if (missing > 0 && !sorted) next = addRows(next, now.delimiter, all.length - 1, missing);
    const edits: { row: number; col: number; value: string }[] = [];
    for (let dy = 0; dy < rowsToWrite; dy++) {
      const y = r0 + dy;
      if (y >= shown.length && sorted) break;
      for (let dx = 0; dx < colsToWrite; dx++) {
        const x = c0 + dx;
        if (x >= latest.current.columns.length) break;
        const value = fillRange ? (cells[0]?.[0] ?? "") : (cells[dy]?.[dx] ?? "");
        if (value !== (y < shown.length ? cellText(y, x) : ""))
          edits.push({ row: y < shown.length ? (shown[y] ?? y) : y, col: x, value });
      }
    }
    apply(setCells(next, now.delimiter, edits), {
      select: { gridRow: r0, col: c0, rows: rowsToWrite, cols: colsToWrite },
    });
  };

  // ---------- Row and column operations: each is a text operation, then the grid is rebuilt from the new text ----------
  const insertRowAt = (below: boolean) => {
    const { edit: now, order: shown } = latest.current;
    if (now === undefined) return;
    const { c0, r0, r1 } = range();
    const after = below ? (shown[r1] ?? r1) : (shown[r0] ?? r0) - 1;
    apply(addRows(now.text, now.delimiter, after, 1), { select: { fileRow: after + 1, col: c0 } });
  };
  const deleteRowsAction = () => {
    const { edit: now } = latest.current;
    if (now === undefined) return;
    const { c0, r0, r1 } = range();
    apply(removeRows(now.text, now.delimiter, fileRows(r0, r1)), {
      select: { gridRow: r0, col: c0 },
    });
  };
  const duplicateRows = () => {
    const { edit: now } = latest.current;
    if (now === undefined) return;
    const { c0, r0, r1 } = range();
    let next = now.text;
    // From the last to the first so that each copy lands under its own row.
    for (const row of fileRows(r0, r1).sort((a, b) => b - a))
      next = copyRow(next, now.delimiter, row);
    apply(next, { select: { fileRow: Math.max(...fileRows(r0, r1)) + 1, col: c0 } });
  };
  const moveRows = (by: -1 | 1) => {
    const { edit: now, rows: all } = latest.current;
    if (now === undefined || latest.current.view.sorts.length > 0) return;
    const { c0, r0, r1 } = range();
    if ((by < 0 && r0 === 0) || (by > 0 && r1 >= all.length - 1)) return;
    const next =
      by < 0
        ? shiftRow(now.text, now.delimiter, r0 - 1, r1)
        : shiftRow(now.text, now.delimiter, r1 + 1, r0);
    apply(next, { select: { gridRow: r0 + by, col: c0, rows: r1 - r0 + 1 } });
  };
  const insertColumnAt = (right: boolean) => {
    const { edit: now, columns: names, view: was } = latest.current;
    if (now === undefined) return;
    const { c0, c1, r0 } = range();
    const at = right ? c1 + 1 : c0;
    apply(addColumn(now.text, now.delimiter, at - 1, names), {
      view: afterInsert(was, at),
      select: { gridRow: r0, col: at },
    });
  };
  const deleteColumnsAction = () => {
    const { edit: now, columns: names, view: was } = latest.current;
    if (now === undefined) return;
    const { c0, c1, r0 } = range();
    const gone = Array.from({ length: c1 - c0 + 1 }, (_, i) => c0 + i);
    if (gone.length >= names.length) return;
    apply(removeColumns(now.text, now.delimiter, gone), {
      view: afterDelete(was, gone),
      select: { gridRow: r0, col: Math.min(c0, names.length - gone.length - 1) },
    });
  };
  const duplicateColumn = () => {
    const { edit: now, view: was } = latest.current;
    if (now === undefined) return;
    const { c0, r0 } = range();
    apply(copyColumn(now.text, now.delimiter, c0), {
      view: afterInsert(was, c0 + 1),
      select: { gridRow: r0, col: c0 + 1 },
    });
  };
  const moveColumnBy = (by: -1 | 1) => {
    const { edit: now, columns: names, view: was } = latest.current;
    if (now === undefined) return;
    const { c0, r0 } = range();
    const to = c0 + by;
    if (to < 0 || to >= names.length) return;
    apply(shiftColumn(now.text, now.delimiter, c0, to), {
      view: afterMove(was, c0, to),
      select: { gridRow: r0, col: to },
    });
  };
  const hideColumns = () => {
    const { c0, c1 } = range();
    const gone = Array.from({ length: c1 - c0 + 1 }, (_, i) => c0 + i);
    if (gone.length >= latest.current.shownCols.length) return;
    sheet.current?.hideColumn(gone);
    setView((was) => ({ ...was, hidden: [...was.hidden, ...gone] }));
  };
  const showColumn = (col: number) => {
    sheet.current?.showColumn(col);
    setView((was) => ({ ...was, hidden: was.hidden.filter((c) => c !== col) }));
  };
  const sortBy = (col: number, dir: "asc" | "desc", add: boolean) =>
    changeView(
      { ...latest.current.view, sorts: sortsAfter(latest.current.view.sorts, col, dir, add) },
      here(),
    );
  const unsort = (col: number) =>
    changeView(
      { ...latest.current.view, sorts: latest.current.view.sorts.filter((s) => s.col !== col) },
      here(),
    );
  const removeDuplicates = () => {
    const { edit: now } = latest.current;
    if (now === undefined) return;
    const result = dropDuplicateRows(now.text, now.delimiter);
    apply(result.text);
    setNote(
      result.removed === 0
        ? "No duplicate rows"
        : `${plural(result.removed, "duplicate row")} removed`,
    );
  };
  const trimAll = () => {
    const { edit: now } = latest.current;
    if (now === undefined) return;
    const next = trim(now.text, now.delimiter);
    apply(next);
    setNote(next === now.text ? "No cell has spaces around it" : "Whitespace trimmed");
  };
  const changeDelimiterTo = (delimiter: Delimiter) => {
    const { edit: now } = latest.current;
    if (now !== undefined && now.delimiter !== delimiter)
      apply(withDelimiter(now.text, now.delimiter, delimiter));
  };
  const openFind = (field: "find" | "replace") => {
    setFind((now) => ({ ...now, open: true }));
    setFindFocus((now) => ({ n: now.n + 1, field }));
  };

  // ---------- The context menus the grid opens, in the order of context-menus.html ----------
  const menu = (
    _: Worksheet,
    __: unknown,
    ___: unknown,
    ____: unknown,
    _____: Item[],
    role: string,
  ): Item[] | null => {
    const { edit: now, view: was } = latest.current;
    const can = now !== undefined;
    const line: Item = { type: "line", title: "" };
    const it = (title: string, onclick: () => void, shortcut?: string): Item => ({
      title,
      onclick,
      ...(shortcut !== undefined && { shortcut }),
    });
    const { c0, c1, r0, r1 } = range();
    const rowCount = r1 - r0 + 1;
    const colCount = c1 - c0 + 1;
    const clean = (items: Item[]): Item[] =>
      items.filter(
        (item, at, all) =>
          !(
            item.type === "line" &&
            (at === 0 || all[at - 1]?.type === "line" || at === all.length - 1)
          ),
      );
    const clipboard = [
      ...(can
        ? [
            it(
              "Cut",
              () => {
                copyRange();
                clearRange();
              },
              "Ctrl+X",
            ),
          ]
        : []),
      it("Copy", copyRange, "Ctrl+C"),
      ...(can
        ? [
            it(
              "Paste",
              () => void navigator.clipboard.readText().then((t) => pasteGrid(fromTsv(t))),
              "Ctrl+V",
            ),
          ]
        : []),
    ];
    const del = (n: number, one: string): string =>
      n > 1 ? `Delete ${n} ${one}s` : `Delete ${one}`;
    if (role === "cell")
      return clean([
        ...clipboard,
        ...(can ? [it("Clear contents", clearRange, "Delete")] : []),
        ...(can && rowCount > 1 ? [it("Fill down", () => fill("down"), "Ctrl+D")] : []),
        ...(can && colCount > 1 ? [it("Fill right", () => fill("right"), "Ctrl+R")] : []),
        ...(can
          ? [
              line,
              it("Insert row above", () => insertRowAt(false)),
              it("Insert row below", () => insertRowAt(true)),
              it("Insert column left", () => insertColumnAt(false)),
              it("Insert column right", () => insertColumnAt(true)),
              line,
              it(del(rowCount, "row"), deleteRowsAction),
              ...(colCount < columns.length
                ? [it(del(colCount, "column"), deleteColumnsAction)]
                : []),
            ]
          : []),
      ]);
    if (role === "row")
      return clean([
        ...(can
          ? [
              it("Insert row above", () => insertRowAt(false)),
              it("Insert row below", () => insertRowAt(true)),
              it(rowCount > 1 ? "Duplicate rows" : "Duplicate row", duplicateRows),
              ...(was.sorts.length === 0 && r0 > 0 ? [it("Move row up", () => moveRows(-1))] : []),
              ...(was.sorts.length === 0 && r1 < latest.current.rows.length - 1
                ? [it("Move row down", () => moveRows(1))]
                : []),
              line,
            ]
          : []),
        ...clipboard,
        ...(can ? [line, it(del(rowCount, "row"), deleteRowsAction)] : []),
      ]);
    if (role === "header") {
      const sortCol = c0;
      return clean([
        it("Sort ascending", () => sortBy(sortCol, "asc", false)),
        it("Sort descending", () => sortBy(sortCol, "desc", false)),
        it("Then by, ascending", () => sortBy(sortCol, "asc", true)),
        it("Then by, descending", () => sortBy(sortCol, "desc", true)),
        ...(was.sorts.some((s) => s.col === sortCol)
          ? [it("Remove from sort", () => unsort(sortCol))]
          : []),
        it("Filter…", () => sheet.current?.openFilter(sortCol)),
        line,
        ...(can
          ? [
              it("Rename column", () => renameHeader(sortCol)),
              it("Insert column left", () => insertColumnAt(false)),
              it("Insert column right", () => insertColumnAt(true)),
              it("Duplicate column", duplicateColumn),
              ...(c0 > 0 ? [it("Move column left", () => moveColumnBy(-1))] : []),
              ...(c1 < columns.length - 1 ? [it("Move column right", () => moveColumnBy(1))] : []),
            ]
          : []),
        ...(colCount < latest.current.shownCols.length ? [it("Hide column", hideColumns)] : []),
        ...(can && colCount < columns.length
          ? [line, it(del(colCount, "column"), deleteColumnsAction)]
          : []),
      ]);
    }
    if (role === "select-all") {
      const delimiters = [
        [",", "comma"],
        ["\t", "tab"],
        [";", "semicolon"],
      ] as const;
      return clean([
        it("Select all", () => sheet.current?.selectAll(), "Ctrl+A"),
        ...(can && past.current.length > 0 ? [line, it("Undo", undo, "Ctrl+Z")] : []),
        ...(can && future.current.length > 0 ? [it("Redo", redo, "Ctrl+Y")] : []),
        line,
        it("Find…", () => openFind("find"), "Ctrl+F"),
        ...(can ? [it("Replace…", () => openFind("replace"), "Ctrl+H")] : []),
        ...(can
          ? [
              line,
              it("Remove duplicate rows", removeDuplicates),
              it("Trim whitespace", trimAll),
              ...delimiters
                .filter(([d]) => d !== now.delimiter)
                .map(([d, label]) =>
                  it(`Use ${label} as the delimiter`, () => changeDelimiterTo(d)),
                ),
            ]
          : []),
        line,
        it("Freeze columns up to the selected one", () =>
          changeView({ ...was, frozen: c1 + 1 }, here())),
        ...(was.frozen > 0
          ? [it("Unfreeze columns", () => changeView({ ...was, frozen: 0 }, here()))]
          : []),
        ...was.hidden.map((col) => it(`Show column ${columns[col] ?? ""}`, () => showColumn(col))),
        ...(was.sorts.length > 0
          ? [it("Clear sorts", () => changeView({ ...was, sorts: [] }, here()))]
          : []),
        it("Clear filters", () => sheet.current?.resetFilters()),
      ]);
    }
    return null;
  };
  /** The editor of a column's name, over its head (the grid's own asks with `prompt`, which the desktop app does not have). */
  const renameHeader = (col: number) => {
    const header = host.current?.querySelector<HTMLElement>(
      `.jss_worksheet thead tr:first-child td[data-x="${col}"]`,
    );
    const around = wrap.current?.getBoundingClientRect();
    if (header === null || header === undefined || around === undefined) return;
    const box = header.getBoundingClientRect();
    setRenaming({
      col,
      left: box.left - around.left,
      top: box.top - around.top,
      width: box.width,
      height: box.height,
      value: latest.current.columns[col] ?? "",
    });
  };
  const commitRename = (value: string) => {
    const open = renaming;
    setRenaming(undefined);
    if (open !== undefined && value !== open.value) sheet.current?.setHeader(open.col, value);
  };

  // ---------- What the grid reports: each event becomes a text operation ----------
  const events = {
    /** Edits, the fill handle, Delete and the replace of the grid: one batch of cell edits, written as such. */
    onafterchanges: (_: Worksheet, changes: jspreadsheet.CellChange[]) => {
      const { edit: now, order: shown } = latest.current;
      if (now === undefined) return;
      const edits = changes
        .map((change) => ({
          row: shown[Number(change.y)] ?? -1,
          col: Number(change.x),
          value: String(change.value ?? ""),
        }))
        .filter((one) => one.row >= 0);
      if (edits.length > 0) apply(setCells(now.text, now.delimiter, edits), { rebuild: false });
    },
    /** A pasted block is written by the formats (so the quoting of the cells it does not touch is kept), then the grid is rebuilt. */
    onbeforepaste: (_: Worksheet, copied: { value: unknown }[][]) => {
      pasteGrid(copied.map((row) => row.map((cell) => String(cell.value ?? ""))));
      return false;
    },
    onchangeheader: (_: Worksheet, col: number | string, value: string) => {
      const { edit: now } = latest.current;
      if (now !== undefined)
        apply(
          setCells(now.text, now.delimiter, [{ row: -1, col: Number(col), value: String(value) }]),
          {
            rebuild: false,
          },
        );
    },
    onresizecolumn: (_: Worksheet, col: number | number[], width: number | number[]) => {
      const cols = Array.isArray(col) ? col : [col];
      const widths = Array.isArray(width) ? width : [width];
      setView((was) => ({
        ...was,
        widths: {
          ...was.widths,
          ...Object.fromEntries(cols.map((c, i) => [c, Math.max(MIN_WIDTH, Number(widths[i]))])),
        },
      }));
    },
    onselection: (_: Worksheet, x1: number, y1: number, x2: number, y2: number) => {
      selection.current = [x1, y1, x2, y2];
    },
    // Rows and columns are inserted and deleted from the menus above (text operations); the grid's own are refused.
    onbeforeinsertrow: () => false,
    onbeforeinsertcolumn: () => false,
    onbeforedeleterow: () => false,
    onbeforedeletecolumn: () => false,
  };
  const handlers = useRef({ menu, events, rename: renameHeader });
  handlers.current = { menu, events, rename: renameHeader };

  // ---------- The grid: built from the text, once for each `gen` ----------
  const syncStrip = useCallback(
    (sheetNow: Worksheet) => {
      const head = host.current?.querySelector<HTMLElement>(".jss_worksheet thead td:first-child");
      setGrid({
        head: head?.offsetWidth ?? 50,
        widths: columns.map((_, col) => Number(sheetNow.getWidth(col)) || DEFAULT_WIDTH),
      });
    },
    [columns],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: the grid is rebuilt when `gen` says so, from `latest`
  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const now = latest.current;
    const fixed = (index: number) => Math.max(MIN_WIDTH, now.view.widths[index] ?? DEFAULT_WIDTH);
    const sheets = withoutInlineHandlers(() =>
      jspreadsheet(element, {
        toolbar: false,
        tabs: false,
        about: false,
        parseFormulas: false,
        autoCasting: false,
        parseHTML: false,
        contextMenu: (
          ...args: Parameters<NonNullable<jspreadsheet.SpreadsheetOptions["contextMenu"]>>
        ) => handlers.current.menu(args[0], args[1], args[2], args[3], args[4], args[5]),
        onafterchanges: (...a) => handlers.current.events.onafterchanges(...a),
        onbeforepaste: (...a) => handlers.current.events.onbeforepaste(a[0], a[1] as never),
        onchangeheader: (a, b, c) => handlers.current.events.onchangeheader(a, b, c as string),
        onresizecolumn: (a, b, c) => handlers.current.events.onresizecolumn(a, b, c),
        onselection: (a, b, c, d, e) => handlers.current.events.onselection(a, b, c, d, e),
        onbeforeinsertrow: () => false,
        onbeforeinsertcolumn: () => false,
        onbeforedeleterow: () => false,
        onbeforedeletecolumn: () => false,
        worksheets: [
          {
            data: now.order.map((row) => (now.rows[row] ?? []).slice()),
            rows: now.order.map((row) => ({ title: String(row + 1), height: ROW_HEIGHT })),
            columns: now.columns.map((title, index) => ({
              title,
              type: "text" as const,
              width: fixed(index),
              align: numeric(index) ? ("right" as const) : ("left" as const),
            })),
            editable: now.edit !== undefined,
            selectionCopy: now.edit !== undefined,
            // Values are text as the file has them: "007" stays "007", and nothing is parsed as a formula or as HTML.
            allowRenameColumn: false,
            allowInsertRow: false,
            allowInsertColumn: false,
            allowDeleteRow: false,
            allowDeleteColumn: false,
            allowComments: false,
            columnSorting: false,
            columnDrag: false,
            rowDrag: false,
            columnResize: true,
            filters: true,
            search: false,
            lazyLoading: true,
            freezeColumns: now.view.frozen,
            defaultRowHeight: ROW_HEIGHT,
            tableOverflow: true,
            tableWidth: element.clientWidth,
            tableHeight: Math.max(element.clientHeight, 200),
            minSpareRows: 0,
            minSpareCols: 0,
          },
        ],
      } as jspreadsheet.SpreadsheetOptions),
    );
    keepCornerUnselectable(element);
    const current = sheets[0] as Worksheet;
    sheet.current = current;
    for (const col of now.view.hidden) current.hideColumn(col);
    // The selection comes back to where it was, or where the operation that rebuilt the grid says.
    const goal = pending.current;
    pending.current = undefined;
    const lastRow = now.order.length - 1;
    if (lastRow >= 0) {
      const col = Math.min(goal?.col ?? selection.current[0], now.columns.length - 1);
      const row =
        goal?.fileRow !== undefined
          ? Math.max(now.order.indexOf(goal.fileRow), 0)
          : Math.min(goal?.gridRow ?? selection.current[1], lastRow);
      current.updateSelectionFromCoords(
        col,
        row,
        Math.min(col + (goal?.cols ?? 1) - 1, now.columns.length - 1),
        Math.min(row + (goal?.rows ?? 1) - 1, lastRow),
      );
    }
    syncStrip(current);
    // The summary strip above the grid scrolls sideways with it; the foot says which rows are in view.
    const content = element.querySelector<HTMLElement>(".jss_content");
    const onScroll = () => {
      if (content === null) return;
      const inner = strip.current?.firstElementChild as HTMLElement | null;
      if (inner !== null && inner !== undefined)
        inner.style.transform = `translateX(${-content.scrollLeft}px)`;
      const first = Math.floor(content.scrollTop / ROW_HEIGHT) + 1;
      const rowsHeight = content.clientHeight - ROW_HEIGHT * 2;
      setWindow({
        first,
        last: Math.min(
          now.order.length,
          first + Math.max(1, Math.ceil(rowsHeight / ROW_HEIGHT)) - 1,
        ),
      });
    };
    content?.addEventListener("scroll", onScroll);
    const watcher = new ResizeObserver(onScroll);
    if (content !== null) watcher.observe(content);
    onScroll();
    // Ctrl+Z, Ctrl+Y: the table's own history (the text), not the grid's, so that undo agrees with Save and the dirty mark.
    const onKey = (pressed: KeyboardEvent) => {
      const target = pressed.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, [contenteditable]") !== null &&
        target?.closest("input, textarea, [contenteditable]") !== undefined
      )
        return;
      const ctrl = pressed.ctrlKey || pressed.metaKey;
      const k = pressed.key.toLowerCase();
      const can = latest.current.edit !== undefined;
      const act: (() => void) | undefined =
        ctrl && k === "z" && !pressed.shiftKey
          ? undo
          : ctrl && (k === "y" || (k === "z" && pressed.shiftKey))
            ? redo
            : ctrl && k === "f"
              ? () => openFind("find")
              : ctrl && k === "h"
                ? () => openFind("replace")
                : ctrl && k === "d" && can
                  ? () => fill("down")
                  : ctrl && k === "r" && can
                    ? () => fill("right")
                    : undefined;
      if (act === undefined) return;
      pressed.preventDefault();
      pressed.stopPropagation();
      act();
    };
    const onDouble = (clicked: MouseEvent) => {
      const td = (clicked.target as HTMLElement).closest<HTMLElement>(
        "thead tr:first-child td[data-x]",
      );
      if (td !== null && latest.current.edit !== undefined)
        handlers.current.rename(Number(td.dataset.x));
    };
    element.addEventListener("dblclick", onDouble);
    element.addEventListener("keydown", onKey, true);
    return () => {
      watcher.disconnect();
      content?.removeEventListener("scroll", onScroll);
      element.removeEventListener("dblclick", onDouble);
      element.removeEventListener("keydown", onKey, true);
      jspreadsheet.destroy(element as never, true);
      sheet.current = undefined;
    };
  }, [gen]);

  // The head's find box filters the rows of the grid (its own search, which only hides rows).
  // biome-ignore lint/correctness/useExhaustiveDependencies: a rebuilt grid (`gen`) starts without the search
  useEffect(() => {
    const current = sheet.current;
    if (current === undefined) return;
    if (query.trim() === "") current.resetSearch();
    else current.search(query.trim());
  }, [query, gen]);

  // ---------- Find and replace ----------
  const { query: findQuery, matchCase, wholeCell, regex } = find;
  const pattern = useMemo(
    () => compileFind({ query: findQuery, matchCase, wholeCell, regex }),
    [findQuery, matchCase, wholeCell, regex],
  );
  const found = useMemo(
    () =>
      find.open && pattern instanceof RegExp ? findCells(rows, order, shownCols, pattern) : [],
    [find.open, pattern, rows, order, shownCols],
  );
  const current = found.length === 0 ? -1 : Math.min(find.at, found.length - 1);
  const goTo = (index: number) => {
    if (found.length === 0) return;
    const at = (index + found.length) % found.length;
    setFind({ ...find, at });
    const cell = found[at];
    if (cell === undefined) return;
    const x = shownCols[cell.col] ?? cell.col;
    sheet.current?.updateSelectionFromCoords(x, cell.row, x, cell.row);
  };
  const replaceCells = (cells: readonly { row: number; col: number }[]) => {
    if (edit === undefined || !(pattern instanceof RegExp)) return;
    const edits = cells
      .map((cell) => {
        const col = shownCols[cell.col] ?? cell.col;
        const fileRow = order[cell.row] ?? cell.row;
        const was = rows[fileRow]?.[col] ?? "";
        return { row: fileRow, col, was, value: replaceValue(was, pattern, find.replacement) };
      })
      .filter((one) => one.value !== one.was)
      .map(({ row, col, value }) => ({ row, col, value }));
    if (edits.length > 0) apply(setCells(edit.text, edit.delimiter, edits), { select: here() });
    setNote(`${plural(edits.length, "cell")} changed`);
  };

  // ---------- The foot ----------
  const totalRows = content.totalRows;
  const matched = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle === "") return rows.length;
    return rows.filter((row) =>
      shownCols.some((col) => (row[col] ?? "").toLowerCase().includes(needle)),
    ).length;
  }, [query, rows, shownCols]);
  const sortedBy = view.sorts.map((sort, at) => (
    <span key={sort.col}>
      {at > 0 && ", then "}
      <b>{columns[sort.col]}</b>, {sort.dir === "asc" ? "ascending" : "descending"}
    </span>
  ));
  const sepMark = <span className="sb-sep" aria-hidden="true" />;
  const label = `${name}, rows 1 to ${rows.length} of ${totalRows}`;
  const shown = shownCols;
  const stripWidth =
    grid.head + shown.reduce((sum, col) => sum + (grid.widths[col] ?? DEFAULT_WIDTH), 0);
  const colgroup = (
    <colgroup>
      <col style={{ width: grid.head }} />
      {shown.map((col) => (
        <col key={col} style={{ width: grid.widths[col] ?? DEFAULT_WIDTH }} />
      ))}
    </colgroup>
  );

  return (
    <>
      {find.open && (
        <FindBar
          state={find}
          onChange={(next) => setFind({ ...find, ...next, at: 0 })}
          count={found.length}
          current={current}
          error={pattern !== undefined && !(pattern instanceof RegExp) ? pattern.error : undefined}
          canReplace={edit !== undefined}
          focus={findFocus}
          onStep={(direction) => goTo(current + direction)}
          onReplace={() => {
            const cell = found[current];
            if (cell !== undefined) replaceCells([cell]);
          }}
          onReplaceAll={() => replaceCells(found)}
          onClose={() => setFind({ ...find, open: false })}
        />
      )}
      <div className="grid-scroll">
        <div className="grid-wrap is-sheet" ref={wrap}>
          <div className="sum-strip" ref={strip}>
            <div style={{ width: stripWidth }}>
              <table
                className="table summary"
                aria-label="Column summary"
                style={{ width: stripWidth }}
              >
                {colgroup}
                <tbody>
                  <tr className="sum-spark">
                    <th scope="row">spread</th>
                    {shown.map((col) => {
                      const one = profile[col];
                      return (
                        <td key={col} className={numeric(col) ? "r" : undefined}>
                          {one === undefined || one.bars.length === 0 ? (
                            <span className="faint">
                              {one?.kind === "empty" ? "no values" : `${one?.unique ?? 0} unique`}
                            </span>
                          ) : (
                            <Spark name={columns[col] ?? ""} profile={one} />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <th scope="row">type</th>
                    {shown.map((col) => (
                      <td key={col} className={numeric(col) ? "r" : undefined}>
                        <span className="ty">{profile[col]?.kind}</span>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">missing</th>
                    {shown.map((col) =>
                      (summary[col]?.missing ?? 0) > 0 ? (
                        <td key={col} className={numeric(col) ? "r" : undefined}>
                          <span className="miss">
                            <Icon name="alert" size="sm" />
                            {summary[col]?.missing}
                          </span>
                        </td>
                      ) : (
                        <td key={col} className={`${numeric(col) ? "r " : ""}faint`.trim()}>
                          0
                        </td>
                      ),
                    )}
                  </tr>
                  {(["min", "max"] as const).map((stat) => (
                    <tr key={stat}>
                      <th scope="row">{stat}</th>
                      {shown.map((col) => (
                        <td key={col} className={numeric(col) ? "r" : undefined}>
                          {profile[col]?.[stat]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {/* biome-ignore lint/a11y/useSemanticElements: a labelled container for the table the grid library builds inside it */}
          <div className="sheet-host" ref={host} role="group" aria-label={label} />
          {renaming !== undefined && (
            <input
              className="cell-input head-input"
              type="text"
              aria-label={`Column name, ${renaming.value}`}
              defaultValue={renaming.value}
              style={{
                left: renaming.left,
                top: renaming.top,
                width: renaming.width,
                height: renaming.height,
              }}
              // The grid takes the focus back at the end of the double click that opened this; it is asked for once that is over.
              ref={(input) => {
                if (input !== null)
                  requestAnimationFrame(() => {
                    input.focus();
                    input.select();
                  });
              }}
              onBlur={(blurred) => commitRename(blurred.target.value)}
              // The grid listens on the whole document for keys and the clipboard: what is typed here stays here.
              onKeyUp={(typed) => typed.nativeEvent.stopPropagation()}
              onPaste={(pasted) => pasted.nativeEvent.stopPropagation()}
              onCopy={(copied) => copied.nativeEvent.stopPropagation()}
              onKeyDown={(typed) => {
                typed.nativeEvent.stopPropagation();
                if (typed.key === "Enter") commitRename(typed.currentTarget.value);
                else if (typed.key === "Escape") setRenaming(undefined);
              }}
            />
          )}
        </div>
        <div className="vscroll" aria-hidden="true">
          <span className="thumb" />
        </div>
      </div>
      <div className="viewer-foot">
        <span className="tnum">
          {rows.length === 0
            ? "No rows"
            : `Rows ${Math.min(window_.first, rows.length)}–${Math.min(Math.max(window_.last, 1), rows.length)} of ${totalRows}`}
        </span>
        {view.sorts.length > 0 && (
          <>
            {sepMark}
            <span>Sorted by {sortedBy}</span>
          </>
        )}
        {query.trim() !== "" && (
          <>
            {sepMark}
            <span>
              {matched} of {rows.length} rows match
            </span>
          </>
        )}
        {sepMark}
        <span
          className="agent-ref is-none"
          title="Not yet available: the agent's references to rows are not sent to the table"
        >
          <Icon name="sparkle" size="sm" />
          No rows referenced by the agent
        </span>
        {note !== "" && (
          <>
            {sepMark}
            <span role="status">{note}</span>
          </>
        )}
        <span className="grow" />
        {rows.length > ON_DEMAND && <span className="faint">Rendered on demand</span>}
      </div>
    </>
  );
}

/** The spread of a column in the summary: bars of equal width, as tall as their counts (files.html's `.spark`). */
function Spark({ name, profile }: { name: string; profile: ColumnProfile }) {
  const { bars, labels, kind, min, max } = profile;
  const n = bars.length;
  const width = (92 - (n - 1) * 2) / n;
  const top = Math.max(...bars);
  const text =
    kind === "category"
      ? `Spread of ${name}: ${labels.map((label, at) => `${label} ${bars[at]}`).join(", ")}`
      : n === 1
        ? `${name} is ${min} in every row`
        : `Spread of ${name}: ${n} equal bins from ${min} to ${max}`;
  return (
    <svg className="spark" viewBox="0 0 92 30" role="img" aria-label={text}>
      {bars.map((count, at) => {
        const height = (28 * count) / top;
        return (
          <rect
            // biome-ignore lint/suspicious/noArrayIndexKey: bars are positional
            key={at}
            x={(at * (width + 2)).toFixed(1)}
            y={(30 - height).toFixed(1)}
            width={width.toFixed(1)}
            height={height.toFixed(1)}
            rx="1.5"
          />
        );
      })}
    </svg>
  );
}
