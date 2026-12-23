import { useLingui } from "@lingui/react/macro";
import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  memo,
  type PointerEvent,
  type RefObject,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "../../ui/Icon";
import { type Cell, isMissing, type Rows } from "./sheet";
import type { Commands } from "./useCommands";
import { boxOf, type Sheet } from "./useSheet";

/** Every row has this height, so which rows are in view is arithmetic (ADR-0072 decision 5). */
const ROW = 30;
/** Rows drawn beyond the edges of the view, so a scroll does not show a gap. */
const BEYOND = 12;
const PAGE = 12;
const NARROWEST = 40;

/** A cell being written: row -1 is the name of a column. */
export interface Editing extends Cell {
  readonly value: string;
  /** The person began by typing over the cell: the caret goes to the end. */
  readonly typed: boolean;
}

export type MenuOf = "Cell" | "Row" | "Column" | "Table";

export interface GridHandle {
  focus(): void;
  /** The place of a column's name on the screen. */
  headOf(col: number): DOMRect | undefined;
}

let pen: CanvasRenderingContext2D | null | undefined;
/** A width that holds a column's name, with room for its arrow, and what its first rows say. */
function widthOf(name: string, rows: Rows, col: number): number {
  pen ??= document.createElement("canvas").getContext("2d");
  const { fontFamily } = getComputedStyle(document.body);
  const measure = (text: string, weight: number, size: number) => {
    if (!pen) return text.length * 7.6;
    pen.font = `${weight} ${size}px ${fontFamily}`;
    return pen.measureText(text).width;
  };
  let longest = "";
  for (const row of rows.slice(0, 200)) {
    const value = row?.[col] ?? "";
    if (value.length > longest.length) longest = value;
  }
  return Math.max(
    56,
    Math.min(320, Math.ceil(Math.max(measure(name, 600, 12) + 18, measure(longest, 400, 13)) + 18)),
  );
}

function Editor({
  editing,
  label,
  right,
  onEnd,
}: {
  editing: Editing;
  label: string;
  right: boolean;
  /** `move`: rows and columns to go from here once it is kept. */
  onEnd(value: string | undefined, move?: readonly [number, number]): void;
}) {
  const over = useRef(false);
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    if (!editing.typed) input.current?.select();
  }, [editing.typed]);
  const end = (keep: boolean, move?: readonly [number, number]) => {
    if (over.current) return;
    over.current = true;
    const value = input.current?.value;
    onEnd(keep ? value : undefined, move);
  };
  // A cell with several lines keeps them: a one-line field would join them.
  const Field = editing.value.includes("\n") ? "textarea" : "input";
  return (
    <Field
      ref={input}
      className={right ? "cell-input r" : "cell-input"}
      aria-label={label}
      defaultValue={editing.value}
      onBlur={() => end(true)}
      onKeyDown={(event: KeyboardEvent) => {
        event.stopPropagation();
        if (event.key === "Enter" && !event.altKey) {
          event.preventDefault();
          end(true, editing.row === -1 ? undefined : [1, 0]);
        } else if (event.key === "Tab") {
          event.preventDefault();
          end(true, [0, event.shiftKey ? -1 : 1]);
        } else if (event.key === "Escape") {
          event.preventDefault();
          end(false);
        }
      }}
    />
  );
}

interface Layout {
  readonly numeric: readonly boolean[];
  readonly sorted: readonly boolean[];
  /** Where a column that stays in view sticks, by column shown; `undefined` for the others. */
  readonly left: readonly (number | undefined)[];
  readonly names: readonly string[];
}
const NO_HITS: readonly number[] = [];

const stick = (left: number | undefined): CSSProperties | undefined =>
  left === undefined ? undefined : { position: "sticky", left };

const Row = memo(function Row({
  n,
  values,
  cols,
  layout,
  at,
  lead,
  from,
  to,
  hits,
  current,
  editing,
  onEnd,
}: {
  /** Its place among the rows shown. */
  n: number;
  values: readonly string[] | undefined;
  cols: readonly number[];
  layout: Layout;
  /** The column of the cell with the focus, when it is in this row. */
  at: number | undefined;
  /** The column of the cell with the outline. */
  lead: number | undefined;
  /** The columns of the range, when it crosses this row. */
  from: number | undefined;
  to: number | undefined;
  hits: readonly number[];
  current: number | undefined;
  editing: Editing | undefined;
  onEnd(value: string | undefined, move?: readonly [number, number]): void;
}) {
  const { t } = useLingui();
  const number = n + 1;
  const head = (
    <th
      scope="row"
      className={layout.left.some((left) => left !== undefined) ? "is-frozen" : undefined}
      style={stick(layout.left.some((left) => left !== undefined) ? 0 : undefined)}
    >
      {number}
    </th>
  );
  if (values === undefined)
    return (
      <tr className="is-pending" aria-rowindex={n + 2} data-row={n}>
        {head}
        {cols.map((col) => (
          <td key={col}>
            <span className="skel" />
          </td>
        ))}
      </tr>
    );
  return (
    <tr aria-rowindex={n + 2} data-row={n}>
      {head}
      {cols.map((col, c) => {
        const value = values[col] ?? "";
        const here = c === at;
        const inside = from !== undefined && to !== undefined && c >= from && c <= to;
        const now = c === current;
        const writing = editing?.col === c;
        const left = layout.left[c];
        const classes = [
          layout.numeric[c] && "r num",
          c === lead && !now && "is-selected",
          inside && "in-range",
          hits.includes(c) && "is-match",
          now && "is-current",
          layout.sorted[c] && "sorted",
          left !== undefined && "is-frozen",
          writing && "is-editing",
        ].filter(Boolean);
        return (
          <td
            key={col}
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the grid pattern names its cells; the mockup has the role on the td
            role="gridcell"
            data-cell={`${n},${c}`}
            tabIndex={here ? 0 : -1}
            aria-selected={here || inside || undefined}
            className={classes.join(" ") || undefined}
            style={stick(left)}
          >
            {writing && editing ? (
              <Editor
                editing={editing}
                label={t`${layout.names[c]}, row ${number}`}
                right={layout.numeric[c] === true}
                onEnd={onEnd}
              />
            ) : isMissing(value) ? (
              <span className="na">NA</span>
            ) : (
              value
            )}
          </td>
        );
      })}
    </tr>
  );
});

/**
 * The table itself: rows drawn as they come into view, one cell or a range selected, the keys of a grid, and an editor
 * in the cell (ADR-0072 decisions 1, 5 and 10; files.html).
 */
export function Grid({
  name,
  sheet,
  commands,
  editing,
  setEditing,
  hits,
  current,
  onMenu,
  handle,
}: {
  name: string;
  sheet: Sheet;
  commands: Commands;
  editing: Editing | undefined;
  setEditing(editing: Editing | undefined): void;
  /** The cells the search found, by row shown. */
  hits: ReadonlyMap<number, readonly number[]>;
  current: Cell | undefined;
  onMenu(of: MenuOf, at: { x: number; y: number }): void;
  handle: RefObject<GridHandle | null>;
}) {
  const { t } = useLingui();
  const { columns, rows, types, order, cols, view, setView, selection, setSelection } = sheet;
  const wrap = useRef<HTMLDivElement>(null);
  const focus = useRef(false);
  const [box, setBox] = useState({ width: 0, height: 600 });
  const [first, setFirst] = useState(0);
  const [resizing, setResizing] = useState<Readonly<Record<number, number>>>();

  useLayoutEffect(() => {
    const element = wrap.current;
    if (element === null) return;
    const measure = () =>
      setBox({ width: element.clientWidth, height: element.clientHeight || 600 });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  // ---------- Widths: what the columns need, stretched to fill the page when there is room ----------
  // biome-ignore lint/correctness/useExhaustiveDependencies: `columns.length` and the arrival of the rows are what matter
  const needed = useMemo(
    () => columns.map((column, col) => widthOf(column, rows, col)),
    // Measured on what the file has when it opens, not on every cell that is written.
    [columns.length, rows[0] === undefined],
  );
  const numbers = Math.max(48, String(order.length).length * 8 + 16);
  const widths = cols.map((col) => (resizing ?? view.widths)[col] ?? needed[col] ?? 100);
  const room = box.width - numbers;
  const sum = widths.reduce((total, width) => total + width, 0);
  // A column whose width the person set keeps it.
  const stretch =
    sum > 0 && resizing === undefined && Object.keys(view.widths).length === 0
      ? Math.max(1, room / sum)
      : 1;
  const drawn = widths.map((width) => Math.floor(width * stretch));
  const wide = numbers + drawn.reduce((total, width) => total + width, 0);
  const place = (col: number) =>
    numbers + drawn.slice(0, col).reduce((total, width) => total + width, 0);

  const drawnKey = view.frozen > 0 ? drawn.slice(0, view.frozen).join() : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: `drawnKey` stands for the places of the columns that stay
  const layout = useMemo<Layout>(
    () => ({
      numeric: cols.map((col) => types[col] === "number"),
      sorted: cols.map((col) => view.sorts.some((sort) => sort.col === col)),
      left: cols.map((_, c) => (c < view.frozen ? place(c) : undefined)),
      names: cols.map((col) => columns[col] ?? ""),
    }),
    [cols, types, view.sorts, view.frozen, columns, drawnKey],
  );

  // ---------- What is in view ----------
  const { at } = selection;
  const range = boxOf(selection);
  const many = range.r1 > range.r0 || range.c1 > range.c0;
  // In a range, the cell it was started from has the outline and takes what is typed; a whole row or column has its first cell.
  const whole =
    (range.c0 === 0 && range.c1 === cols.length - 1) ||
    (range.r0 === 0 && range.r1 === order.length - 1);
  const lead = many && !whole ? selection.from : at;
  const count = Math.ceil(box.height / ROW);
  const top = Math.max(0, Math.min(first - BEYOND, order.length - 1));
  const bottom = Math.min(order.length, first + count + BEYOND);
  // The cell with the focus is always drawn, or the keys would be lost when it is scrolled away.
  const drawnRows = Array.from({ length: Math.max(0, bottom - top) }, (_, i) => top + i);
  if (at.row >= 0 && at.row < top) drawnRows.unshift(at.row);
  else if (at.row >= bottom && at.row < order.length) drawnRows.push(at.row);

  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new place of the focus moves the view
  useLayoutEffect(() => {
    const element = wrap.current;
    if (element === null) return;
    if (at.row >= 0) {
      const y = at.row * ROW;
      const seen = element.clientHeight - ROW;
      if (y < element.scrollTop) element.scrollTop = y;
      else if (y + ROW > element.scrollTop + seen) element.scrollTop = y + ROW - seen;
    }
    if (at.col >= view.frozen) {
      const x = place(at.col);
      const kept = place(view.frozen);
      const end = x + (drawn[at.col] ?? 0);
      if (view.frozen === 0 && at.col === 0) element.scrollLeft = 0;
      else if (x - (view.frozen > 0 ? kept : 0) < element.scrollLeft)
        element.scrollLeft = x - (view.frozen > 0 ? kept : 0);
      else if (end > element.scrollLeft + element.clientWidth)
        element.scrollLeft = end - element.clientWidth;
    }
  }, [at.row, at.col]);
  useLayoutEffect(() => {
    if (!focus.current || editing !== undefined) return;
    focus.current = false;
    wrap.current
      ?.querySelector<HTMLElement>('td[tabindex="0"], th[tabindex="0"]')
      ?.focus({ preventScroll: true });
  });
  useImperativeHandle(handle, () => ({
    focus: () => {
      wrap.current
        ?.querySelector<HTMLElement>('td[tabindex="0"], th[tabindex="0"]')
        ?.focus({ preventScroll: true });
    },
    headOf: (col) => wrap.current?.querySelector(`th[data-col="${col}"]`)?.getBoundingClientRect(),
  }));

  const select = (next: Cell, grow = false) => {
    focus.current = true;
    setSelection({ at: next, from: grow ? selection.from : next });
  };
  /** The name of a column has the focus, and all of its cells are selected. */
  const selectColumn = (col: number, grow = false) => {
    focus.current = true;
    setSelection({
      at: { row: -1, col },
      from: { row: order.length - 1, col: grow ? selection.from.col : col },
    });
  };
  const step = (dr: number, dc: number, grow = false) => {
    const row = Math.max(0, Math.min(order.length - 1, at.row + dr));
    const col = Math.max(0, Math.min(cols.length - 1, at.col + dc));
    if (order.length === 0) selectColumn(col);
    else select({ row, col }, grow);
  };
  const startEdit = (cell: Cell, typed?: string) => {
    if (!commands.canEdit) return;
    const value = cell.row === -1 ? (layout.names[cell.col] ?? "") : sheet.cell(cell.row, cell.col);
    setEditing({ ...cell, value: typed ?? value, typed: typed !== undefined });
  };

  const latest = useRef({ editing, layout });
  latest.current = { editing, layout };
  const endEdit = useRef<(value: string | undefined, move?: readonly [number, number]) => void>(
    () => {},
  );
  endEdit.current = (value, move) => {
    if (editing === undefined) return;
    const was =
      editing.row === -1 ? layout.names[editing.col] : sheet.cell(editing.row, editing.col);
    if (value !== undefined && value !== was && (editing.row !== -1 || value.trim() !== ""))
      commands.setCell(editing.row, editing.col, value);
    setEditing(undefined);
    // Leaving the cell with the pointer goes where the pointer went.
    if (value === undefined || move !== undefined || document.activeElement === document.body)
      focus.current = true;
    if (move !== undefined && editing.row !== -1) step(...move);
  };
  const onEnd = useRef((value: string | undefined, move?: readonly [number, number]) =>
    endEdit.current(value, move),
  ).current;

  // ---------- Pointer ----------
  const cellAt = (target: EventTarget | null): Cell | undefined => {
    const cell = (target as Element | null)?.closest?.<HTMLElement>("[data-cell]")?.dataset.cell;
    if (cell === undefined) return undefined;
    const [row = 0, col = 0] = cell.split(",").map(Number);
    return { row, col };
  };
  const headAt = (target: EventTarget | null): number | undefined => {
    const col = (target as Element | null)?.closest?.<HTMLElement>("[data-col]")?.dataset.col;
    return col === undefined ? undefined : Number(col);
  };
  const rowAt = (target: EventTarget | null): number | undefined => {
    const head = (target as Element | null)?.closest?.("tbody th");
    return head ? Number((head.parentElement as HTMLElement).dataset.row) : undefined;
  };
  const selectRow = (row: number, grow = false) => {
    focus.current = true;
    setSelection({
      at: { row, col: 0 },
      from: { row: grow ? selection.from.row : row, col: cols.length - 1 },
    });
  };
  const dragging = useRef<"cell" | "row" | "col">(undefined);
  useEffect(() => {
    const end = () => {
      dragging.current = undefined;
    };
    window.addEventListener("pointerup", end);
    return () => window.removeEventListener("pointerup", end);
  }, []);
  const onPointerDown = (event: PointerEvent) => {
    const target = event.target as Element;
    if (event.button !== 0 || target.closest(".cell-input, .col-resize")) return;
    const cell = cellAt(target);
    const row = rowAt(target);
    const col = headAt(target);
    if (cell !== undefined) select(cell, event.shiftKey);
    else if (row !== undefined) selectRow(row, event.shiftKey);
    else if (col !== undefined) selectColumn(col, event.shiftKey);
    else return;
    dragging.current = cell ? "cell" : row !== undefined ? "row" : "col";
    if (event.shiftKey) event.preventDefault();
  };
  const onPointerOver = (event: PointerEvent) => {
    if (dragging.current === undefined || event.buttons !== 1) return;
    const cell = cellAt(event.target);
    if (dragging.current === "cell" && cell) select(cell, true);
    const row = rowAt(event.target);
    if (dragging.current === "row" && row !== undefined) selectRow(row, true);
    const col = headAt(event.target);
    if (dragging.current === "col" && col !== undefined) selectColumn(col, true);
  };
  const openMenu = (target: Element, x: number, y: number) => {
    const cell = cellAt(target);
    const row = rowAt(target);
    const col = headAt(target);
    if (cell !== undefined) {
      const kept =
        cell.row >= range.r0 &&
        cell.row <= range.r1 &&
        cell.col >= range.c0 &&
        cell.col <= range.c1;
      if (!kept) select(cell);
      onMenu("Cell", { x, y });
    } else if (row !== undefined) {
      const whole = range.c0 === 0 && range.c1 === cols.length - 1;
      if (!whole || row < range.r0 || row > range.r1) selectRow(row);
      onMenu("Row", { x, y });
    } else if (col !== undefined) {
      selectColumn(col);
      onMenu("Column", { x, y });
    } else onMenu("Table", { x, y });
  };
  const onContextMenu = (event: MouseEvent) => {
    if ((event.target as Element).closest(".cell-input")) return;
    event.preventDefault();
    openMenu(event.target as Element, event.clientX, event.clientY);
  };
  const onResize = (event: PointerEvent, col: number, c: number) => {
    event.preventDefault();
    event.stopPropagation();
    const bar = event.currentTarget as HTMLElement;
    bar.setPointerCapture(event.pointerId);
    // The other columns keep the width they are drawn with.
    const now = Object.fromEntries(cols.map((one, i) => [one, drawn[i] ?? 100]));
    const start = event.clientX;
    const from = drawn[c] ?? 100;
    let next: Record<number, number> = { ...view.widths, ...now };
    const move = (moved: globalThis.PointerEvent) => {
      next = { ...next, [col]: Math.max(NARROWEST, Math.round(from + moved.clientX - start)) };
      setResizing(next);
    };
    const end = () => {
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("pointerup", end);
      setResizing(undefined);
      setView({ ...view, widths: next });
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", end);
  };

  // ---------- Keys ----------
  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    const inHead = target.matches("th[data-col]");
    if (!inHead && !target.matches("[data-cell]")) return;
    const { key, shiftKey } = event;
    const ctrl = event.ctrlKey || event.metaKey;
    const act = (run: () => void) => {
      event.preventDefault();
      event.stopPropagation();
      run();
    };
    if (key === "ContextMenu" || (key === "F10" && shiftKey)) {
      const around = target.getBoundingClientRect();
      return act(() => openMenu(target, around.left + 30, around.bottom - 8));
    }
    if (event.altKey) return;
    if (key === "F2" || (key === "Enter" && !ctrl)) return act(() => startEdit(lead));
    if (ctrl) {
      const run = {
        a: commands.selectAll,
        z: shiftKey ? commands.redo : commands.undo,
        y: commands.redo,
        d: commands.fillDown,
        r: commands.fillRight,
      }[key.toLowerCase()];
      if (run !== undefined) {
        focus.current = true;
        return act(run);
      }
    }
    if (inHead) {
      if (key === "ArrowDown" && order.length > 0)
        return act(() => select({ row: 0, col: at.col }));
      if (ctrl && key === "Home" && order.length > 0) return act(() => select({ row: 0, col: 0 }));
      if (ctrl && key === "End" && order.length > 0)
        return act(() => select({ row: order.length - 1, col: cols.length - 1 }));
      const col =
        key === "ArrowLeft"
          ? ctrl
            ? 0
            : at.col - 1
          : key === "ArrowRight"
            ? ctrl
              ? cols.length - 1
              : at.col + 1
            : key === "Home"
              ? 0
              : key === "End"
                ? cols.length - 1
                : undefined;
      if (col !== undefined)
        act(() => selectColumn(Math.max(0, Math.min(cols.length - 1, col)), shiftKey));
      return;
    }
    const far = ctrl ? Number.MAX_SAFE_INTEGER : 1;
    const move = {
      ArrowDown: [far, 0],
      ArrowUp: [-far, 0],
      ArrowLeft: [0, -far],
      ArrowRight: [0, far],
      Home: [ctrl ? -far : 0, -Number.MAX_SAFE_INTEGER],
      End: [ctrl ? far : 0, Number.MAX_SAFE_INTEGER],
      PageDown: [PAGE, 0],
      PageUp: [-PAGE, 0],
    }[key];
    if (key === "ArrowUp" && at.row === 0 && !shiftKey && !ctrl)
      return act(() => selectColumn(at.col));
    if (move !== undefined) return act(() => step(move[0] ?? 0, move[1] ?? 0, shiftKey));
    if (key === "Delete" || key === "Backspace") return act(commands.clear);
    if (key === "Escape" && many) return act(() => select(at));
    if (key.length === 1 && !ctrl) act(() => startEdit(lead, key));
  };

  const spacer = (rowsLeftOut: number, key: string) =>
    rowsLeftOut > 0 && (
      // biome-ignore lint/a11y/noAriaHiddenOnFocusable: the room of the rows that are not drawn; nothing in it takes the focus
      <tr className="vspacer" key={key} aria-hidden="true" style={{ height: rowsLeftOut * ROW }}>
        <td colSpan={cols.length + 1} />
      </tr>
    );
  let next = 0;
  // One flat list: a row keeps its element, and its focus, when the rows around it change.
  const body = drawnRows.flatMap((n) => {
    const before = spacer(n - next, `before ${n}`);
    next = n + 1;
    const inside = many && n >= range.r0 && n <= range.r1;
    return [
      before,
      <Row
        key={n}
        n={n}
        values={rows[order[n] ?? -1]}
        cols={cols}
        layout={layout}
        at={at.row === n ? at.col : undefined}
        lead={lead.row === n ? lead.col : undefined}
        from={inside ? range.c0 : undefined}
        to={inside ? range.c1 : undefined}
        hits={hits.get(n) ?? NO_HITS}
        current={current?.row === n ? current.col : undefined}
        editing={editing?.row === n ? editing : undefined}
        onEnd={onEnd}
      />,
    ];
  });
  const frozen = view.frozen > 0;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys and the pointer of the grid inside it
    <div
      className="grid-wrap"
      ref={wrap}
      onScroll={(event) => setFirst(Math.floor(event.currentTarget.scrollTop / ROW))}
      onPointerDown={onPointerDown}
      onPointerOver={onPointerOver}
      onDoubleClick={(event) => {
        const cell = cellAt(event.target);
        const col = headAt(event.target);
        if ((event.target as Element).closest(".cell-input, .col-resize")) return;
        if (cell !== undefined) startEdit(cell);
        else if (col !== undefined) startEdit({ row: -1, col });
      }}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
      onCopy={(event) => {
        if ((event.target as Element).closest(".cell-input")) return;
        event.preventDefault();
        event.clipboardData.setData("text/plain", commands.text());
      }}
      onCut={(event) => {
        if ((event.target as Element).closest(".cell-input")) return;
        event.preventDefault();
        event.clipboardData.setData("text/plain", commands.text());
        commands.clear();
      }}
      onPaste={(event) => {
        if ((event.target as Element).closest(".cell-input")) return;
        event.preventDefault();
        focus.current = true;
        commands.pasteText(event.clipboardData.getData("text/plain"));
      }}
    >
      <table
        className={view.loose ? "table data-table is-loose" : "table data-table"}
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the grid pattern on a table, as the mockup has it
        role="grid"
        aria-label={name}
        aria-rowcount={order.length + 1}
        aria-colcount={cols.length + 1}
        aria-multiselectable="true"
        aria-readonly={commands.canEdit ? undefined : true}
        style={{ width: wide }}
      >
        <colgroup>
          <col style={{ width: numbers }} />
          {cols.map((col, c) => (
            <col key={col} style={{ width: drawn[c] }} />
          ))}
        </colgroup>
        <thead>
          <tr aria-rowindex={1}>
            <th
              scope="col"
              data-corner=""
              aria-label={t`Row number`}
              className={frozen ? "is-frozen" : undefined}
              style={frozen ? { left: 0, zIndex: 4 } : undefined}
            >
              #
            </th>
            {cols.map((col, c) => {
              const sort = view.sorts.find((one) => one.col === col);
              const filtered = view.filters[col] !== undefined;
              const writing = editing?.row === -1 && editing.col === c;
              const left = layout.left[c];
              return (
                <th
                  key={col}
                  scope="col"
                  data-col={c}
                  tabIndex={at.row === -1 && at.col === c ? 0 : -1}
                  aria-sort={
                    sort === undefined ? undefined : sort.dir === "asc" ? "ascending" : "descending"
                  }
                  className={
                    [
                      layout.numeric[c] && "r",
                      sort && "sorted",
                      filtered && "filtered",
                      writing && "is-editing",
                      left !== undefined && "is-frozen",
                    ]
                      .filter(Boolean)
                      .join(" ") || undefined
                  }
                  style={left === undefined ? undefined : { left, zIndex: 4 }}
                >
                  {writing && editing ? (
                    <Editor
                      editing={editing}
                      label={t`Name of the column`}
                      right={false}
                      onEnd={onEnd}
                    />
                  ) : (
                    <>
                      {columns[col]}
                      {filtered && <Icon name="filter" size="sm" />}
                      {sort && <Icon name={sort.dir === "asc" ? "arrow-up" : "arrow-down"} />}
                    </>
                  )}
                  <span className="col-resize" onPointerDown={(event) => onResize(event, col, c)} />
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {body}
          {spacer(order.length - next, "after")}
        </tbody>
      </table>
    </div>
  );
}
