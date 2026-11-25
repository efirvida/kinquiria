import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import type { LegacyRead } from "../shared/legacyRead";
import type { Cell } from "./edit";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3, useGrouping: false });

/** What the table draws: the same whether the rows come from the buffer (editable) or from the server's read (above the edit limit). */
export type TableContent = Pick<
  Extract<LegacyRead, { kind: "csv" }>,
  "columns" | "rows" | "summary" | "totalRows"
>;

/** What the person can do to the table; absent, the table is only read. Each one changes the text of the shared buffer. */
export interface TableEdit {
  setCell(cell: Cell, value: string): void;
  addRow(after: number): void;
  removeRow(row: number): void;
  addColumn(after: number): void;
  removeColumn(col: number): void;
}

const same = (a: Cell | undefined, b: Cell | undefined): boolean =>
  a !== undefined && b !== undefined && a.row === b.row && a.col === b.col;

/** The row and column actions of files-csv-edit.html, on the selected cell. */
function EditBar({
  edit,
  columns,
  rows,
  selected,
  onSelect,
}: {
  edit: TableEdit;
  columns: readonly string[];
  rows: number;
  selected: Cell | undefined;
  onSelect(cell: Cell | undefined): void;
}) {
  const only = columns.length <= 1;
  return (
    <div className="edit-bar" role="toolbar" aria-label="Edit table">
      <button
        className="btn btn-sm"
        type="button"
        title="Add a row below the selected row"
        onClick={() => {
          edit.addRow(selected?.row ?? rows - 1);
          if (selected !== undefined) onSelect({ row: selected.row + 1, col: selected.col });
        }}
      >
        <Icon name="plus" />
        Add row
      </button>
      <button
        className="btn btn-sm"
        type="button"
        title="Delete the selected row"
        aria-disabled={selected === undefined ? true : undefined}
        onClick={() => {
          if (selected === undefined) return;
          edit.removeRow(selected.row);
          onSelect({ row: Math.max(0, Math.min(selected.row, rows - 2)), col: selected.col });
        }}
      >
        <Icon name="trash" />
        Delete row
      </button>
      <span className="sb-sep" aria-hidden="true" />
      <button
        className="btn btn-sm"
        type="button"
        title="Add a column after the selected column"
        onClick={() => {
          edit.addColumn(selected?.col ?? columns.length - 1);
          if (selected !== undefined) onSelect({ row: selected.row, col: selected.col + 1 });
        }}
      >
        <Icon name="plus" />
        Add column
      </button>
      <button
        className="btn btn-sm"
        type="button"
        title="Delete the selected column"
        aria-disabled={selected === undefined || only ? true : undefined}
        onClick={() => {
          if (selected === undefined || only) return;
          edit.removeColumn(selected.col);
          onSelect({ row: selected.row, col: Math.min(selected.col, columns.length - 2) });
        }}
      >
        <Icon name="trash" />
        Delete column
      </button>
      <span className="grow" />
      {selected !== undefined && (
        <span className="edit-hint">
          Row {selected.row + 1} · {columns[selected.col] ?? ""}
        </span>
      )}
    </div>
  );
}

/** The columns of the table are the numbers of the summary: the summary and the rows share their widths. */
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
  const shown = content.rows.length;
  const needle = query.trim().toLowerCase();
  const rows =
    needle === ""
      ? content.rows.map((row, index) => ({ row, index }))
      : content.rows
          .map((row, index) => ({ row, index }))
          .filter(({ row }) => row.some((cell) => cell.toLowerCase().includes(needle)));
  const label =
    needle === ""
      ? `${name}, rows 1 to ${shown} of ${content.totalRows}`
      : `${name}, ${rows.length} matching rows of ${shown}`;
  const numeric = content.summary.map((summary) => summary.type === "number");
  const cell = (column: number) => (numeric[column] ? "r" : undefined);

  const [selected, setSelected] = useState<Cell>();
  const [editing, setEditingState] = useState<{ cell: Cell; draft: string }>();
  // The cell being edited, also kept where an event that fires while the input goes away (its blur) reads it at once.
  const live = useRef<{ cell: Cell; draft: string }>(undefined);
  const setEditing = (next: { cell: Cell; draft: string } | undefined) => {
    live.current = next;
    setEditingState(next);
  };
  const body = useRef<HTMLTableSectionElement>(null);
  // Focus follows the selection when the keyboard or an action moved it, not while the person types in a cell.
  const [moved, setMoved] = useState(0);
  useEffect(() => {
    if (moved === 0 || editing !== undefined || selected === undefined) return;
    body.current
      ?.querySelector<HTMLElement>(`[data-cell="${selected.row},${selected.col}"]`)
      ?.focus();
  }, [moved, editing, selected]);

  const move = (to: Cell) => {
    setSelected(to);
    setMoved((n) => n + 1);
  };
  const clamp = (to: Cell): Cell => ({
    row: Math.min(Math.max(to.row, 0), Math.max(shown - 1, 0)),
    col: Math.min(Math.max(to.col, 0), Math.max(content.columns.length - 1, 0)),
  });

  const commit = (next: Cell | undefined) => {
    const open = live.current;
    if (open === undefined || edit === undefined) return;
    const { cell: at, draft } = open;
    setEditing(undefined);
    if (draft !== (content.rows[at.row]?.[at.col] ?? "")) edit.setCell(at, draft);
    if (next !== undefined) move(clamp(next));
  };

  const onCellKey = (pressed: KeyboardEvent<HTMLTableCellElement>, at: Cell) => {
    if (edit === undefined || pressed.target !== pressed.currentTarget) return;
    const current = content.rows[at.row]?.[at.col] ?? "";
    const arrows: Record<string, Cell> = {
      ArrowUp: { row: at.row - 1, col: at.col },
      ArrowDown: { row: at.row + 1, col: at.col },
      ArrowLeft: { row: at.row, col: at.col - 1 },
      ArrowRight: { row: at.row, col: at.col + 1 },
    };
    const arrow = arrows[pressed.key];
    if (arrow !== undefined) {
      pressed.preventDefault();
      move(clamp(arrow));
    } else if (pressed.key === "Enter" || pressed.key === "F2") {
      pressed.preventDefault();
      setEditing({ cell: at, draft: current });
    } else if (pressed.key === "Delete" || pressed.key === "Backspace") {
      pressed.preventDefault();
      if (current !== "") edit.setCell(at, "");
    } else if (
      pressed.key.length === 1 &&
      !pressed.ctrlKey &&
      !pressed.metaKey &&
      !pressed.altKey
    ) {
      pressed.preventDefault();
      setEditing({ cell: at, draft: pressed.key });
    }
  };

  const columns = (
    <colgroup>
      <col style={{ width: 60 }} />
      {content.columns.map((column, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a column name may repeat
        <col key={index} />
      ))}
    </colgroup>
  );
  const firstShown = rows[0]?.index;
  return (
    <>
      {edit && (
        <EditBar
          edit={edit}
          columns={content.columns}
          rows={shown}
          selected={selected}
          onSelect={(to) => {
            setEditing(undefined);
            if (to === undefined) setSelected(undefined);
            else move(to);
          }}
        />
      )}
      <div className="grid-scroll">
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
        <div className="grid-wrap" tabIndex={0}>
          <table className="table summary" aria-label="Column summary">
            {columns}
            <tbody>
              <tr className="sum-spark">
                <th scope="row">spread</th>
                {content.columns.map((column, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a column name may repeat
                  <td key={index} className={cell(index)}>
                    <svg
                      className="spark"
                      viewBox="0 0 92 30"
                      role="img"
                      aria-label={`Spread of ${column}: not yet available, the server sends no distribution`}
                    >
                      <title>Spread: not yet available, the server sends no distribution</title>
                      <line x1="0" y1="28" x2="92" y2="28" strokeDasharray="2 3" />
                    </svg>
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">type</th>
                {content.summary.map((summary, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                  <td key={index} className={cell(index)}>
                    <span className="ty">{summary.type}</span>
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">missing</th>
                {content.summary.map((summary, index) =>
                  summary.missing > 0 ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                    <td key={index} className={cell(index)}>
                      <span className="miss">
                        <Icon name="alert" size="sm" />
                        {summary.missing}
                      </span>
                    </td>
                  ) : (
                    // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                    <td key={index} className={`${cell(index) ?? ""} faint`.trim()}>
                      0
                    </td>
                  ),
                )}
              </tr>
              {(["min", "max"] as const).map((stat) => (
                <tr key={stat}>
                  <th scope="row">{stat}</th>
                  {content.summary.map((summary, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                    <td key={index} className={cell(index)}>
                      {summary.type === "number" ? number.format(summary[stat]) : ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <table className="table data-table" aria-label={label}>
            {columns}
            <thead>
              <tr>
                <th scope="col" className="r">
                  #
                </th>
                {content.columns.map((column, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a column name may repeat
                  <th scope="col" key={index} className={cell(index)}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody ref={body}>
              {rows.map(({ row, index }) => (
                <tr key={index}>
                  <th scope="row">{index + 1}</th>
                  {row.map((value, column) => {
                    const at = { row: index, col: column };
                    const isSelected = same(selected, at);
                    const isEditing = editing !== undefined && same(editing.cell, at);
                    const classes = [
                      cell(column),
                      isSelected && "is-selected",
                      isEditing && "is-editing",
                    ]
                      .filter(Boolean)
                      .join(" ");
                    const reachable =
                      isSelected ||
                      (selected === undefined && index === firstShown && column === 0);
                    return (
                      <td
                        // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
                        key={column}
                        className={classes === "" ? undefined : classes}
                        {...(edit && {
                          "data-cell": `${index},${column}`,
                          tabIndex: reachable ? 0 : -1,
                          "aria-current": isSelected ? true : undefined,
                          onClick: () => {
                            if (!isEditing) {
                              setEditing(undefined);
                              setSelected(at);
                            }
                          },
                          onDoubleClick: () => setEditing({ cell: at, draft: value }),
                          onKeyDown: (pressed: KeyboardEvent<HTMLTableCellElement>) =>
                            onCellKey(pressed, at),
                        })}
                      >
                        {isEditing ? (
                          <input
                            className={`cell-input${cell(column) ? " r" : ""}`}
                            type="text"
                            aria-label={`${content.columns[column] ?? ""}, row ${index + 1}`}
                            value={editing.draft}
                            // biome-ignore lint/a11y/noAutofocus: the input opens from the person's own key or double click
                            autoFocus
                            onFocus={(focused) =>
                              focused.target.setSelectionRange(
                                editing.draft.length,
                                editing.draft.length,
                              )
                            }
                            onChange={(changed) =>
                              setEditing({ cell: at, draft: changed.target.value })
                            }
                            onBlur={() => commit(undefined)}
                            onKeyDown={(pressed) => {
                              if (pressed.key === "Enter") {
                                pressed.preventDefault();
                                commit({ row: index + 1, col: column });
                              } else if (pressed.key === "Tab") {
                                pressed.preventDefault();
                                commit({ row: index, col: column + (pressed.shiftKey ? -1 : 1) });
                              } else if (pressed.key === "Escape") {
                                pressed.preventDefault();
                                setEditing(undefined);
                                setMoved((n) => n + 1);
                              }
                            }}
                          />
                        ) : value === "" ? (
                          <span className="na">NA</span>
                        ) : (
                          value
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="viewer-foot">
        <span className="tnum">
          Rows 1–{shown} of {content.totalRows}
        </span>
        {needle !== "" && (
          <>
            <span className="sb-sep" aria-hidden="true" />
            <span>
              {rows.length} of {shown} rows match
            </span>
          </>
        )}
        {edit && (
          <>
            <span className="grow" />
            <span className="faint">Enter edits a cell, Esc cancels</span>
          </>
        )}
      </div>
    </>
  );
}
