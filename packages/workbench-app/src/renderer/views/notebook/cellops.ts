import {
  blankCell,
  linesOf,
  textOf,
  withText,
  // @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
} from "./cells.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { blockEnd, hiddenKeys } from "./collapse.ts";
import type { NbCell, Row } from "./types";

/**
 * The cell operations of the keyboard model (ADR-0064 decision 1), pure: each takes the cells and the
 * selection and answers the new cells and selection, or nothing when there is nothing to do. They never
 * touch a cell they do not change, so a row that an operation leaves alone is the very object it was, and
 * undoing leaves outputs and run records exactly where they were.
 */

/**
 * The selection: the active cell (the one with the focus, JupyterLab's "active") and the range of
 * selected cells, `from` to `to` in the order of the notebook. The active cell is inside the range.
 */
export interface Sel {
  readonly active: string;
  readonly from: string;
  readonly to: string;
}

export const single = (key: string): Sel => ({ active: key, from: key, to: key });

const at = (rows: readonly Row[], key: string): number => rows.findIndex((row) => row.key === key);

/** The selection if every key in it is still a cell; else the first cell (or nothing). */
export function valid(rows: readonly Row[], sel: Sel | undefined): Sel | undefined {
  if (
    sel !== undefined &&
    at(rows, sel.active) >= 0 &&
    at(rows, sel.from) >= 0 &&
    at(rows, sel.to) >= 0
  )
    return at(rows, sel.from) <= at(rows, sel.to) ? sel : single(sel.active);
  const first = rows[0];
  return first === undefined ? undefined : single(first.key);
}

/** The selected cells, in the order of the notebook. */
export function selectedRows(rows: readonly Row[], sel: Sel): Row[] {
  return rows.slice(at(rows, sel.from), at(rows, sel.to) + 1);
}

export const selectedKeys = (rows: readonly Row[], sel: Sel): string[] =>
  selectedRows(rows, sel).map((row) => row.key);

/** Where the range is anchored: the end opposite to the active cell. */
function anchorOf(rows: readonly Row[], sel: Sel): number {
  return sel.active === sel.from ? at(rows, sel.to) : at(rows, sel.from);
}

function between(rows: readonly Row[], anchor: number, active: number, keep?: string): Sel {
  const first = rows[Math.min(anchor, active)];
  const last = rows[Math.max(anchor, active)];
  const key = keep ?? rows[active]?.key;
  if (!first || !last || key === undefined) return single(rows[active]?.key ?? "");
  return { active: key, from: first.key, to: last.key };
}

/** The place of the next cell that is shown from `from`, going by `by`; where `from` is when there is none. Cells under a collapsed heading are skipped. */
function shown(rows: readonly Row[], from: number, by: -1 | 1): number {
  const hidden = hiddenKeys(rows);
  for (let place = from + by; place >= 0 && place < rows.length; place += by)
    if (!hidden.has(rows[place]?.key ?? "")) return place;
  return from;
}

/** ↑ ↓ K J: the next cell that is shown becomes the only selected cell. At the end of the notebook nothing moves. */
export function moveActive(rows: readonly Row[], sel: Sel, by: -1 | 1): Sel {
  const next = rows[shown(rows, at(rows, sel.active), by)];
  return next === undefined ? sel : single(next.key);
}

/** Shift+↑ / Shift+↓: the range grows towards `by` from its anchor, and shrinks when it comes back. Hidden cells are stepped over. */
export function extend(rows: readonly Row[], sel: Sel, by: -1 | 1): Sel {
  const active = shown(rows, at(rows, sel.active), by);
  return between(rows, anchorOf(rows, sel), active);
}

/** Shift+Home / Shift+End. */
export function extendToEdge(rows: readonly Row[], sel: Sel, edge: "top" | "bottom"): Sel {
  const hidden = hiddenKeys(rows);
  const last = rows.findLastIndex((row) => !hidden.has(row.key));
  return between(rows, anchorOf(rows, sel), edge === "top" ? 0 : last);
}

/** Shift+click: every cell between the active one and the one clicked; the active cell stays. */
export function extendTo(rows: readonly Row[], sel: Sel, key: string): Sel {
  const active = at(rows, sel.active);
  const target = at(rows, key);
  if (active < 0 || target < 0) return sel;
  return between(rows, active, target, sel.active);
}

/** Ctrl/⌘+A: every cell is selected and the active cell stays. */
export function selectAll(rows: readonly Row[], sel: Sel): Sel {
  const first = rows[0];
  const last = rows[rows.length - 1];
  return first && last ? { active: sel.active, from: first.key, to: last.key } : sel;
}

/** What an operation needs to make cells: a key for the view, and an id when the file has ids. */
export interface Env {
  key(): string;
  id(): string | undefined;
}

export interface Done {
  readonly rows: Row[];
  /** Nothing is selected in a notebook without cells. */
  readonly sel: Sel | undefined;
  /** The active cell goes to its editor (as after inserting a heading, or splitting). */
  readonly edit?: boolean;
}

export type Op = (rows: readonly Row[], sel: Sel, env: Env) => Done | undefined;

const originOf = (cell: NbCell): Record<string, unknown> | undefined => {
  const mark = (cell.metadata as Record<string, unknown> | undefined)?.kinquiria;
  return typeof mark === "object" && mark !== null ? (mark as Record<string, unknown>) : undefined;
};
const byAgent = (cell: NbCell): boolean => originOf(cell)?.origin === "agent";

/** The metadata without the record of a run: a cell that is not the one that ran must not claim its run. */
function withoutRun(metadata: NbCell["metadata"]): Readonly<Record<string, unknown>> {
  const mark = originOf({ metadata } as NbCell);
  if (mark === undefined || !("run" in mark)) return metadata ?? {};
  const { run: _run, ...rest } = mark;
  return { ...metadata, kinquiria: rest };
}

/** A cell of another type with the same source: a code cell loses nothing it keeps, a cell that leaves code loses its outputs and count. */
export function retype(cell: NbCell, kind: "code" | "markdown" | "raw"): NbCell {
  if (cell.cell_type === kind) return cell;
  const { cell_type: _t, ...rest } = cell as NbCell & {
    outputs?: unknown;
    execution_count?: unknown;
  };
  const { outputs: _o, execution_count: _c, ...bare } = rest;
  const metadata = withoutRun(cell.metadata);
  return (
    kind === "code"
      ? { ...bare, metadata, cell_type: "code", execution_count: null, outputs: [] }
      : { ...bare, metadata, cell_type: kind }
  ) as NbCell;
}

const rowFor = (cell: NbCell, env: Env): Row => ({ key: env.key(), cell, ran: false });

/** Where a new cell goes: above the active cell, or below it and below what it hides, so that the new cell is shown. */
function placeFor(rows: readonly Row[], sel: Sel, where: "above" | "below"): number {
  const place = at(rows, sel.active);
  if (place < 0) return place;
  return where === "below" ? blockEnd(rows, place) + 1 : place;
}

function insert(rows: readonly Row[], place: number, made: Row[], edit: boolean): Done {
  const next = [...rows.slice(0, place), ...made, ...rows.slice(place)];
  const first = made[0];
  const last = made[made.length - 1];
  const sel: Sel | undefined =
    first && last ? { active: last.key, from: first.key, to: last.key } : undefined;
  return { rows: next, sel, ...(edit ? { edit: true } : {}) };
}

/** A / B: a cell above or below the active one, as the only selected cell. `Shift+A/B` makes a heading and edits it. */
export function insertCell(
  where: "above" | "below",
  kind: "code" | "markdown" | "raw" = "code",
  text = "",
): Op {
  return (rows, sel, env) => {
    const place = placeFor(rows, sel, where);
    if (place < 0 && rows.length > 0) return undefined;
    const cell = blankCell(kind, env.id());
    const made = rowFor(text === "" ? cell : withText(cell, text), env);
    return insert(rows, Math.max(0, place), [made], text !== "");
  };
}

/** The cell at the end of an empty notebook, and after the active cell of any other. */
export const insertAtEnd =
  (kind: "code" | "markdown"): Op =>
  (rows, sel, env) => {
    const place = rows.length === 0 ? 0 : placeFor(rows, sel, "below");
    return insert(rows, Math.max(0, place), [rowFor(blankCell(kind, env.id()), env)], false);
  };

/** D D, X: the selected cells go; the cell that takes their place (else the one before) is selected. */
export const deleteCells: Op = (rows, sel) => {
  const first = at(rows, sel.from);
  const last = at(rows, sel.to);
  if (first < 0 || last < first) return undefined;
  const next = [...rows.slice(0, first), ...rows.slice(last + 1)];
  const taken = next[first] ?? next[first - 1];
  return { rows: next, sel: taken === undefined ? undefined : single(taken.key) };
};

/** C, X: the cells as they are; cells are never changed in place, so holding them is a copy. */
export const copyOf = (rows: readonly Row[], sel: Sel): NbCell[] =>
  selectedRows(rows, sel).map((row) => row.cell);

/** V / Shift+V: new cells (a new id each) below or above the active one; they become the selection. */
export function pasteCells(cells: readonly NbCell[], where: "above" | "below"): Op {
  return (rows, sel, env) => {
    if (cells.length === 0) return undefined;
    const made = cells.map((cell) => {
      const { id: _id, ...rest } = cell as NbCell & { id?: string };
      const id = env.id();
      return rowFor((id === undefined ? rest : { ...rest, id }) as NbCell, env);
    });
    const place = rows.length === 0 ? 0 : placeFor(rows, sel, where);
    return insert(rows, Math.max(0, place), made, false);
  };
}

/** M, Y, R: the selected cells become this type. */
export function changeType(kind: "code" | "markdown" | "raw"): Op {
  return (rows, sel) => {
    const keys = new Set(selectedKeys(rows, sel));
    let changed = false;
    const next = rows.map((row) => {
      if (!keys.has(row.key) || row.cell.cell_type === kind) return row;
      changed = true;
      return { ...row, cell: retype(row.cell, kind), ran: false };
    });
    return changed ? { rows: next, sel } : undefined;
  };
}

/** 1–6: a Markdown cell's first line becomes a heading of this level; other cells are not touched. */
export function heading(level: number): Op {
  const marks = `${"#".repeat(level)} `;
  return (rows, sel) => {
    const keys = new Set(selectedKeys(rows, sel));
    let changed = false;
    const next = rows.map((row) => {
      if (!keys.has(row.key) || row.cell.cell_type !== "markdown") return row;
      const text = textOf(row.cell);
      const edited = withText(row.cell, `${marks}${text.replace(/^#{1,6}[ \t]*/, "")}`);
      if (edited === row.cell) return row;
      changed = true;
      return { ...row, cell: edited };
    });
    return changed ? { rows: next, sel } : undefined;
  };
}

/** The first cell with the text of all, as Jupyter joins them; it has not run as this text. */
function joined(group: readonly Row[]): Row | undefined {
  const [first] = group;
  if (first === undefined) return undefined;
  const text = group.map((row) => textOf(row.cell)).join("\n\n");
  let cell = withText(first.cell, text);
  if (cell.cell_type === "code")
    cell = { ...cell, execution_count: null, outputs: [], metadata: withoutRun(cell.metadata) };
  // A cell the agent wrote stays marked as the agent's when it is merged into another (ADR-0052): the person's say is still to come.
  if (group.some((row) => byAgent(row.cell)) && !byAgent(cell))
    cell = {
      ...cell,
      metadata: { ...cell.metadata, kinquiria: { ...originOf(cell), origin: "agent" } },
    } as NbCell;
  return { ...first, cell, ran: false };
}

function mergeRange(rows: readonly Row[], from: number, to: number): Done | undefined {
  if (from < 0 || to >= rows.length || to <= from) return undefined;
  const merged = joined(rows.slice(from, to + 1));
  if (merged === undefined) return undefined;
  return {
    rows: [...rows.slice(0, from), merged, ...rows.slice(to + 1)],
    sel: single(merged.key),
  };
}

/** Shift+M: the selected cells become one; a single cell merges with the one below. */
export const mergeSelected: Op = (rows, sel) => {
  const from = at(rows, sel.from);
  const to = at(rows, sel.to);
  return from === to ? mergeRange(rows, from, from + 1) : mergeRange(rows, from, to);
};

/** Ctrl+Backspace. */
export const mergeAbove: Op = (rows, sel) => {
  const place = at(rows, sel.active);
  return mergeRange(rows, place - 1, place);
};

/** Ctrl+Shift+M. */
export const mergeBelow: Op = (rows, sel) => {
  const place = at(rows, sel.active);
  return mergeRange(rows, place, place + 1);
};

/** Ctrl+Shift+-: the active cell ends at the cursor and the rest is a new cell below it, edited. */
export function splitAt(offset: number): Op {
  return (rows, sel, env) => {
    const place = at(rows, sel.active);
    const row = rows[place];
    if (row === undefined) return undefined;
    const text = textOf(row.cell);
    const cut = Math.max(0, Math.min(text.length, offset));
    const head = withText(row.cell, text.slice(0, cut).trim());
    const { id: _id, ...bare } = retype(row.cell, row.cell.cell_type) as NbCell & { id?: string };
    const id = env.id();
    const rest = {
      ...bare,
      ...(id === undefined ? {} : { id }),
      source: linesOf(text.slice(cut).trim()),
      ...(row.cell.cell_type === "code"
        ? { execution_count: null, outputs: [], metadata: withoutRun(row.cell.metadata) }
        : {}),
    } as NbCell;
    const made = rowFor(rest, env);
    return {
      rows: [...rows.slice(0, place), { ...row, cell: head }, made, ...rows.slice(place + 1)],
      sel: single(made.key),
      edit: true,
    };
  };
}

/**
 * Ctrl+Shift+↑ / ↓: the selected block swaps places with the next cell that is shown, and with what that cell hides when it is a
 * collapsed heading. The selection stays.
 */
export function moveBlock(by: -1 | 1): Op {
  return (rows, sel) => {
    const from = at(rows, sel.from);
    const to = at(rows, sel.to);
    if (from < 0 || (by < 0 && from === 0) || (by > 0 && to === rows.length - 1)) return undefined;
    const block = rows.slice(from, to + 1);
    if (by < 0) {
      const start = shown(rows, from, -1);
      if (start === from) return undefined;
      const neighbour = rows.slice(start, from);
      return {
        rows: [...rows.slice(0, start), ...block, ...neighbour, ...rows.slice(to + 1)],
        sel,
      };
    }
    const end = blockEnd(rows, to + 1);
    const neighbour = rows.slice(to + 1, end + 1);
    const next = [...rows.slice(0, from), ...neighbour, ...block, ...rows.slice(end + 1)];
    return { rows: next, sel };
  };
}
