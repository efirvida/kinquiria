import { useLingui } from "@lingui/react/macro";
import type { MenuAction, MenuRow } from "../../ui/Menu";
import { eolOf } from "../index";
import { askRow } from "../shared/askRow";
import type { Delimiter } from "./edit";
import type { Commands } from "./useCommands";
import type { Sheet } from "./useSheet";

/** The menus of the table (files-table.js): of a cell, a row, a column, its corner, and the "…" of the file. */
export function useSheetMenus({
  sheet,
  commands,
  startEdit,
  openFilter,
  openFind,
  put,
  ask,
}: {
  sheet: Sheet;
  commands: Commands;
  /** Opens the editor of the cell with the focus, or of the name of its column. */
  startEdit(at?: { readonly row: number; readonly col: number }): void;
  openFilter(col: number): void;
  /** Absent where there are no cells to look in: the chart. */
  openFind?: () => void;
  /** "Put in the manuscript…", of the whole table. */
  put: MenuAction;
  ask(task: string | undefined): void;
}) {
  const { t } = useLingui();
  const { edit, view, selection, cols, columns } = sheet;
  const reason = t`This table is read only.`;
  /** A row that changes the file: with its reason when the table is only read. */
  const change = (row: MenuAction): MenuRow => {
    if (commands.canEdit) return row;
    const { run: _, sub: __, ...rest } = row;
    return { ...rest, reason };
  };
  const agent = askRow(
    [t`Look for errors in these cells`, t`Explain these values`, t`Add a column…`],
    ask,
  );
  const clipboard = [
    change({ label: t`Cut`, keys: "Ctrl+X", run: commands.cut }),
    { label: t`Copy`, keys: "Ctrl+C", run: commands.copy },
    change({ label: t`Paste`, keys: "Ctrl+V", run: commands.paste }),
  ];
  const newRows = [
    { label: t`Row above`, run: () => commands.insertRow(false) },
    { label: t`Row below`, run: () => commands.insertRow(true) },
  ];
  const newColumns = [
    { label: t`Column to the left`, run: () => commands.insertColumn(false) },
    { label: t`Column to the right`, run: () => commands.insertColumn(true) },
  ];
  const undo = change({ label: t`Undo`, keys: "Ctrl+Z", run: commands.undo });
  const find: readonly MenuRow[] = openFind
    ? [{ label: t`Find and replace`, keys: "Ctrl+F", run: openFind }]
    : [];
  const clean = change({
    label: t`Clean up`,
    sub: [
      { label: t`Remove repeated rows`, run: commands.removeRepeated },
      { label: t`Remove spaces around values`, run: commands.trim },
    ],
  });
  const look: MenuRow = {
    label: t`View`,
    sub: [
      { label: t`Keep the header in view`, checked: !view.loose, run: commands.toggleHeader },
      {
        label: t`Keep columns up to the selected one in view`,
        checked: commands.isFrozenHere,
        run: commands.freeze,
      },
      { label: t`Show hidden columns`, run: commands.showHidden },
      { label: t`Clear filters and order`, run: commands.clearView },
    ],
  };
  const separator = change({
    label: t`Separator`,
    sub: (
      [
        [",", t`Comma`],
        ["\t", t`Tab`],
        [";", t`Semicolon`],
      ] as const satisfies readonly (readonly [Delimiter, string])[]
    ).map(([value, label]) => ({
      label,
      radio: true,
      checked: edit?.delimiter === value,
      run: () => commands.setDelimiter(value),
    })),
  });

  return {
    cell: (): readonly MenuRow[] => [
      change({ label: t`Edit cell`, keys: "F2", run: () => startEdit() }),
      "-",
      ...clipboard,
      change({ label: t`Clear`, keys: "Delete", run: commands.clear }),
      "-",
      change({ label: t`Insert`, sub: [...newRows, ...newColumns] }),
      change({
        label: t`Delete`,
        sub: [
          { label: t`Row`, run: commands.deleteRows },
          { label: t`Column`, run: commands.deleteColumns },
        ],
      }),
      "-",
      agent,
    ],
    row: (): readonly MenuRow[] => [
      ...clipboard,
      "-",
      change({ label: t`Insert`, sub: newRows }),
      change({ label: t`Duplicate row`, run: commands.duplicateRows }),
      change({ label: t`Delete row`, danger: true, run: commands.deleteRows }),
      "-",
      agent,
    ],
    column: (): readonly MenuRow[] => {
      const col = cols[selection.at.col] ?? 0;
      return [
        {
          label: t`Order`,
          sub: [
            { label: t`Smallest first`, run: () => commands.orderBy(col, "asc", false) },
            { label: t`Largest first`, run: () => commands.orderBy(col, "desc", false) },
            "-",
            {
              label: t`Then by this, smallest first`,
              run: () => commands.orderBy(col, "asc", true),
            },
            {
              label: t`Then by this, largest first`,
              run: () => commands.orderBy(col, "desc", true),
            },
          ],
        },
        { label: t`Filter…`, run: () => openFilter(selection.at.col) },
        "-",
        change({
          label: t`Rename column`,
          keys: "F2",
          run: () => startEdit({ row: -1, col: selection.at.col }),
        }),
        change({ label: t`Insert`, sub: newColumns }),
        change({
          label: t`Move or copy`,
          sub: [
            { label: t`Move to the left`, run: () => commands.moveColumn(-1) },
            { label: t`Move to the right`, run: () => commands.moveColumn(1) },
            { label: t`Duplicate`, run: commands.duplicateColumn },
          ],
        }),
        { label: t`Hide column`, run: commands.hideColumns },
        change({ label: t`Delete column`, danger: true, run: commands.deleteColumns }),
        "-",
        agent,
      ];
    },
    columnName: () => t`Column ${columns[cols[selection.at.col] ?? 0] ?? ""}`,
    corner: (): readonly MenuRow[] => [
      { label: t`Select all`, keys: "Ctrl+A", run: commands.selectAll },
      undo,
      ...find,
      "-",
      clean,
      look,
      separator,
    ],
    /** The rows of "More for this table" before and after the host's own. */
    file: [undo, ...find, "-", clean, look, separator, "-", put] satisfies readonly MenuRow[],
    agent,
    /** The menu of the kind of file in the status bar. */
    kind: (): readonly MenuRow[] => [
      change({
        label: t`Line endings`,
        sub: (["LF", "CRLF"] as const).map((value) => ({
          label: value,
          radio: true,
          checked: edit !== undefined && eolOf(edit.text) === value,
          run: () => commands.setEol(value),
        })),
      }),
      separator,
    ],
  };
}
