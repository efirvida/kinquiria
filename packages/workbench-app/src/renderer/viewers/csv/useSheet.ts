import { useEffect, useMemo, useRef, useState } from "react";
import { ofProject } from "../../ui/of-project";
import type { Delimiter } from "./edit";
import { type Cell, type ColumnType, type Rows, typeOf, viewRows } from "./sheet";
import { NO_VIEW, type View } from "./view";

/** How many changes Ctrl+Z goes back over. */
const HISTORY = 100;

/** The text a table is edited in; absent for a table that is only read. */
export interface TableEdit {
  readonly text: string;
  readonly delimiter: Delimiter;
  setText(text: string): void;
}

/** Cells of the table as it is shown: `row` in the order of the rows shown, `col` among the columns shown. */
export interface Selection {
  /** The cell with the focus; row -1 is the name of a column. */
  readonly at: Cell;
  /** Where a range began; the same cell when there is none. */
  readonly from: Cell;
}
export interface Box {
  readonly r0: number;
  readonly r1: number;
  readonly c0: number;
  readonly c1: number;
}
export const boxOf = ({ at, from }: Selection): Box => ({
  r0: Math.max(0, Math.min(at.row, from.row)),
  r1: Math.max(0, at.row, from.row),
  c0: Math.min(at.col, from.col),
  c1: Math.max(at.col, from.col),
});

interface Snapshot {
  readonly text: string;
  readonly view: View;
}

const START: Selection = { at: { row: 0, col: 0 }, from: { row: 0, col: 0 } };

/** The views of the tables, as the person left them while the application is open; none of it is in the file. */
const views = ofProject(new Map<string, View>());

/** The table as it is looked at and edited: what Table and Chart share, and what stays when the mode changes. */
export function useSheet({
  path,
  columns,
  rows,
  edit,
}: {
  path: string;
  columns: readonly string[];
  rows: Rows;
  edit: TableEdit | undefined;
}) {
  const [view, setViewState] = useState<View>(() => {
    const kept = views.get(path) ?? NO_VIEW;
    // The file may have fewer columns than when it was last looked at.
    const fits = [
      ...kept.sorts.map((sort) => sort.col),
      ...kept.hidden,
      ...Object.keys(kept.filters).map(Number),
    ].every((col) => col < columns.length);
    return fits ? kept : NO_VIEW;
  });
  const setView = (next: View) => {
    views.set(path, next);
    setViewState(next);
  };
  const [chosen, setSelection] = useState<Selection>(START);

  const types = useMemo<readonly ColumnType[]>(
    () => columns.map((_, col) => typeOf(rows, col)),
    [columns, rows],
  );
  const order = useMemo(
    () => viewRows(rows, types, view.sorts, view.filters),
    [rows, types, view.sorts, view.filters],
  );
  const cols = useMemo(
    () => columns.map((_, col) => col).filter((col) => !view.hidden.includes(col)),
    [columns, view.hidden],
  );

  // What is selected stays inside the table when its rows or its columns go away; a table with no rows has only its head.
  const inside = ({ row, col }: Cell): Cell => ({
    row: Math.min(row, order.length - 1),
    col: Math.max(0, Math.min(col, cols.length - 1)),
  });
  const selection: Selection = { at: inside(chosen.at), from: inside(chosen.from) };

  // The history of the text and of the view that goes with it, so that undo agrees with Save.
  const past = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const written = useRef(edit?.text);
  const text = edit?.text;
  useEffect(() => {
    // The text changed somewhere else (the Text mode, a reload): what is remembered no longer fits it.
    if (text === written.current) return;
    past.current = [];
    future.current = [];
    written.current = text;
  }, [text]);

  /** Writes a new text, with the view that goes with it. */
  const write = (next: string, changed: View = view) => {
    if (edit === undefined) return;
    if (next !== edit.text) {
      past.current = [...past.current.slice(-(HISTORY - 1)), { text: edit.text, view }];
      future.current = [];
      written.current = next;
      edit.setText(next);
    }
    setView(changed);
  };
  const restore = (from: Snapshot[], to: Snapshot[]): boolean => {
    const snapshot = from.pop();
    if (snapshot === undefined || edit === undefined) return false;
    to.push({ text: edit.text, view });
    written.current = snapshot.text;
    edit.setText(snapshot.text);
    setView(snapshot.view);
    return true;
  };

  return {
    columns,
    rows,
    types,
    /** The rows shown, as places in `rows`. */
    order,
    /** The columns shown, as places in `columns`. */
    cols,
    view,
    setView,
    edit,
    write,
    undo: () => restore(past.current, future.current),
    redo: () => restore(future.current, past.current),
    selection,
    setSelection,
    /** The text of a cell shown; "" outside the table. */
    cell: (row: number, col: number): string => rows[order[row] ?? -1]?.[cols[col] ?? -1] ?? "",
  };
}
export type Sheet = ReturnType<typeof useSheet>;
