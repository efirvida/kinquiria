import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useMemo, useRef, useState } from "react";
import { Menu, type MenuAction, type MenuPoint, type MenuRow } from "../../ui/Menu";
import { useContribution } from "../shared/useContribution";
import type { DocumentHandle, HostApi, LiveContributions } from "../types";
import { FilterBox } from "./FilterBox";
import { FindBar, type FindState } from "./FindBar";
import { cellFragment } from "./fragment";
import { type Editing, Grid, type GridHandle, type MenuOf } from "./Grid";
import { compileFind, findCells, replaceValue } from "./sheet";
import { useSheetMenus } from "./sheetMenus";
import { useTableLive } from "./tableLive";
import { useCommands } from "./useCommands";
import { boxOf, type Sheet } from "./useSheet";

/** How long a word about what was done stays in the status bar, as in the mockup. */
const SAID = 4000;
/** What the agent is given of a selection: enough to answer about it, not a whole file. */
const MOST_ASKED = 20_000;

/** The table of a CSV or TSV: it is read, ordered, filtered and edited here (files.html, ADR-0072). */
export function CsvTable({
  name,
  kind,
  document,
  host,
  sheet,
  facts,
  modes,
  put,
}: {
  name: string;
  /** "CSV", "TSV". */
  kind: string;
  document: DocumentHandle;
  host: HostApi;
  sheet: Sheet;
  facts: Pick<LiveContributions, "size" | "facts" | "columns">;
  modes: LiveContributions["modes"];
  /** "Put in the manuscript…". */
  put: MenuAction;
}) {
  const { t } = useLingui();
  const { columns, rows, order, cols, view, setView, edit, selection, setSelection } = sheet;
  const [note, setNote] = useState("");
  useEffect(() => {
    if (note === "") return;
    const timer = setTimeout(() => setNote(""), SAID);
    return () => clearTimeout(timer);
  }, [note]);
  // A column renamed here keeps what was said of it. The old name keeps it too, for an undo.
  const commands = useCommands(sheet, setNote, (from, to) => {
    const { path } = document;
    void host
      .request("columns.read", { path })
      .then(({ columns: said }) => {
        const was = said.find(({ name: one }) => one === from);
        if (was === undefined || said.some(({ name: one }) => one === to)) return undefined;
        const { what = "", unit = "" } = was;
        return host.request("columns.save", { path, columns: [{ name: to, what, unit }] });
      })
      // The Details say why it cannot be read; the name of the column was changed all the same.
      .catch(() => {});
  });
  const grid = useRef<GridHandle>(null);
  const [editing, setEditing] = useState<Editing>();
  const [menu, setMenu] = useState<{ label: string; rows: readonly MenuRow[]; at: MenuPoint }>();
  const [filtering, setFiltering] = useState<{ col: number; anchor: DOMRect }>();

  // ---------- Find and replace ----------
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
  const openFind = (field: "find" | "replace" = "find") => {
    setFind((now) => ({ ...now, open: true }));
    setFindFocus(({ n }) => ({ n: n + 1, field }));
  };
  const { query, matchCase, wholeCell, regex } = find;
  const pattern = useMemo(
    () => compileFind({ query, matchCase, wholeCell, regex }),
    [query, matchCase, wholeCell, regex],
  );
  const found = useMemo(
    () => (find.open && pattern instanceof RegExp ? findCells(rows, order, cols, pattern) : []),
    [find.open, pattern, rows, order, cols],
  );
  const hits = useMemo(() => {
    const byRow = new Map<number, number[]>();
    for (const { row, col } of found) {
      const inRow = byRow.get(row);
      if (inRow) inRow.push(col);
      else byRow.set(row, [col]);
    }
    return byRow;
  }, [found]);
  const current = found.length === 0 ? -1 : Math.min(find.at, found.length - 1);
  const currentCell = found[current];
  // The table follows the match; the focus stays in the bar.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only another match moves the table
  useEffect(() => {
    if (currentCell !== undefined) setSelection({ at: currentCell, from: currentCell });
  }, [currentCell?.row, currentCell?.col]);
  const replaceCells = (cells: typeof found) => {
    if (!(pattern instanceof RegExp)) return;
    commands.replace(
      cells.flatMap((cell) => {
        const row = order[cell.row];
        const col = cols[cell.col];
        if (row === undefined || col === undefined) return [];
        const was = rows[row]?.[col] ?? "";
        const value = replaceValue(was, pattern, find.replacement);
        return value === was ? [] : [{ row, col, value }];
      }),
    );
  };

  // Find, undo and redo work wherever the focus is in the page, except where something is being written.
  const keys = useRef({ openFind, commands });
  keys.current = { openFind, commands };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || !host.isCurrent()) return;
      const target = event.target as Element;
      const writing = target.closest("input, textarea, [contenteditable], .monaco-editor") !== null;
      if (target.closest(".dock, [role=dialog]") || (writing && !target.closest(".find-bar")))
        return;
      const key = event.key.toLowerCase();
      const { openFind: open, commands: act } = keys.current;
      const run =
        event.shiftKey && key !== "z"
          ? undefined
          : key === "f"
            ? () => open("find")
            : key === "h"
              ? () => open("replace")
              : writing
                ? undefined
                : key === "z"
                  ? event.shiftKey
                    ? act.redo
                    : act.undo
                  : key === "y"
                    ? act.redo
                    : undefined;
      if (run === undefined) return;
      event.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [host]);

  // ---------- Menus ----------
  const menus = useSheetMenus({
    sheet,
    put,
    commands,
    startEdit: (at = selection.at) => {
      const value = at.row === -1 ? columns[cols[at.col] ?? -1] : sheet.cell(at.row, at.col);
      setEditing({ ...at, value: value ?? "", typed: false });
    },
    openFilter: (col) => {
      const anchor = grid.current?.headOf(col);
      if (anchor) setFiltering({ col, anchor });
    },
    openFind,
    ask: (task) => {
      const { c0, c1 } = boxOf(selection);
      const names = cols
        .slice(c0, c1 + 1)
        .map((col) => columns[col])
        .join("\t");
      host.ask(task, `${names}\n${commands.text()}`.slice(0, MOST_ASKED));
    },
  });
  // The rows of a menu are made when it is drawn, so they act on the selection the right click made.
  const [asked, setAsked] = useState<{ of: MenuOf; at: { x: number; y: number } }>();
  useEffect(() => {
    if (asked === undefined) return;
    setAsked(undefined);
    const { of, at } = asked;
    setMenu(
      of === "Cell"
        ? { label: t`Cell`, rows: menus.cell(), at }
        : of === "Row"
          ? { label: t`Row`, rows: menus.row(), at }
          : of === "Column"
            ? { label: menus.columnName(), rows: menus.column(), at }
            : { label: t`Table`, rows: menus.corner(), at },
    );
  }, [asked, menus, t]);

  // The agent is told which cells are selected, by their place in the file.
  const { r0, r1, c0, c1 } = boxOf(selection);
  const cells = cellFragment(order.slice(Math.max(r0, 0), r1 + 1), cols.slice(c0, c1 + 1));
  useEffect(() => host.publishCells(cells === "cell=" ? undefined : cells), [host, cells]);
  useEffect(() => () => host.publishCells(undefined), [host]);

  // ---------- What is said of the file ----------
  const live = useTableLive({ document, sheet, facts, modes, kind, menus, note });
  useContribution(host, live, JSON.stringify(live));

  // ---------- The foot ----------
  const hiddenRows = rows.length - order.length;
  const hiddenCols = view.hidden.length;
  const range = boxOf(selection);
  const chosen = (range.r1 - range.r0 + 1) * (range.c1 - range.c0 + 1);
  const shown = order.length;
  const total = rows.length;
  const dot = " · ";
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
          onStep={(direction) => {
            if (found.length > 0)
              setFind({ ...find, at: (current + direction + found.length) % found.length });
          }}
          onReplace={() => currentCell && replaceCells([currentCell])}
          onReplaceAll={() => replaceCells(found)}
          onClose={() => {
            setFind({ ...find, open: false });
            grid.current?.focus();
          }}
        />
      )}
      <Grid
        name={name}
        sheet={sheet}
        commands={commands}
        editing={editing}
        setEditing={setEditing}
        hits={hits}
        current={currentCell}
        onMenu={(of, at) => setAsked({ of, at })}
        handle={grid}
      />
      <div className="viewer-foot">
        <span>
          {hiddenRows > 0 ? (
            <Trans>
              {shown} rows of {total}
            </Trans>
          ) : (
            <Plural value={total} one="# row" other="# rows" />
          )}
          {view.sorts.map((sort, at) => {
            const column = <b>{columns[sort.col]}</b>;
            return (
              <span key={sort.col}>
                {at === 0 ? dot : ", "}
                {at === 0 ? <Trans>ordered by {column}</Trans> : <Trans>then by {column}</Trans>}
                {sort.dir === "desc" && <Trans>, largest first</Trans>}
              </span>
            );
          })}
          {hiddenRows > 0 && (
            <>
              {dot}
              <Trans>
                <b>
                  <Plural value={hiddenRows} one="# row hidden" other="# rows hidden" />
                </b>{" "}
                by the filter
              </Trans>
            </>
          )}
          {hiddenCols > 0 && (
            <>
              {dot}
              <b>
                <Plural value={hiddenCols} one="# column hidden" other="# columns hidden" />
              </b>
            </>
          )}
          {chosen > 1 && (
            <>
              {dot}
              <Plural value={chosen} one="# cell selected" other="# cells selected" />
            </>
          )}
        </span>
        <span className="grow" />
        {(hiddenRows > 0 || hiddenCols > 0) && (
          <button className="btn btn-sm btn-ghost" type="button" onClick={commands.showAll}>
            <Trans>Show everything</Trans>
          </button>
        )}
      </div>
      {menu && (
        <Menu
          label={menu.label}
          rows={menu.rows}
          at={menu.at}
          onClose={(refocus) => {
            setMenu(undefined);
            if (refocus) grid.current?.focus();
          }}
        />
      )}
      {filtering && (
        <FilterBox
          name={columns[cols[filtering.col] ?? -1] ?? ""}
          col={cols[filtering.col] ?? 0}
          rows={rows}
          filter={view.filters[cols[filtering.col] ?? -1]}
          anchor={filtering.anchor}
          onFilter={(filter) => {
            const col = cols[filtering.col] ?? 0;
            const { [col]: _, ...others } = view.filters;
            setView({ ...view, filters: filter ? { ...others, [col]: filter } : others });
            setFiltering(undefined);
            grid.current?.focus();
          }}
          onClose={(refocus) => {
            setFiltering(undefined);
            if (refocus) grid.current?.focus();
          }}
        />
      )}
    </>
  );
}
