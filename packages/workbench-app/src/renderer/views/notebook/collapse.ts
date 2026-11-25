import type { Op, Sel } from "./cellops.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { outputsOf, textOf } from "./cells.ts";
import type { NbCell, Row } from "./types";

/**
 * What a cell can hide, pure (ADR-0064): the outputs of a code cell (`O`) and the cells under a Markdown heading (←/→).
 * Both are kept in the cell's metadata under JupyterLab's own keys, so a file opened there agrees with this one:
 * `metadata.jupyter.outputs_hidden` for outputs (the key nbformat's `jupyter` namespace defines) and
 * `metadata.heading_collapsed` for a heading (the key JupyterLab 4 writes).
 */

type Meta = Record<string, unknown>;
const metaOf = (cell: NbCell): Meta => (cell.metadata ?? {}) as Meta;
const jupyterOf = (cell: NbCell): Meta => {
  const mark = metaOf(cell).jupyter;
  return typeof mark === "object" && mark !== null ? (mark as Meta) : {};
};

/** Whether the cell's outputs are hidden (`O`). */
export const outputsHidden = (cell: NbCell): boolean => jupyterOf(cell).outputs_hidden === true;

/** The cell with its outputs hidden or shown; the very same cell when nothing changes. Showing leaves no key behind. */
export function withOutputsHidden(cell: NbCell, hidden: boolean): NbCell {
  if (outputsHidden(cell) === hidden) return cell;
  const { outputs_hidden: _hidden, ...rest } = jupyterOf(cell);
  const jupyter = hidden ? { ...rest, outputs_hidden: true } : rest;
  const { jupyter: _old, ...others } = metaOf(cell);
  const metadata = Object.keys(jupyter).length === 0 ? others : { ...others, jupyter };
  return { ...cell, metadata } as NbCell;
}

/** The level (1–6) of a Markdown cell whose first line is an ATX heading ("## Title"); nothing for any other cell. */
export function headingLevel(cell: NbCell): number | undefined {
  if (cell.cell_type !== "markdown") return undefined;
  const first = textOf(cell).split("\n", 1)[0] ?? "";
  const found = /^\s{0,3}(#{1,6})(?:[ \t]|$)/.exec(first);
  return found?.[1]?.length;
}

/** Whether a heading is collapsed (JupyterLab's `heading_collapsed`). */
export const headingCollapsed = (cell: NbCell): boolean => metaOf(cell).heading_collapsed === true;

/** The heading with its section collapsed or expanded; the same cell when nothing changes. Expanding leaves no key behind. */
export function withHeadingCollapsed(cell: NbCell, collapsed: boolean): NbCell {
  if (headingCollapsed(cell) === collapsed) return cell;
  const { heading_collapsed: _collapsed, ...others } = metaOf(cell);
  return {
    ...cell,
    metadata: collapsed ? { ...others, heading_collapsed: true } : others,
  } as NbCell;
}

/** A heading in a notebook, with the cells it hides while it is collapsed. */
export interface Section {
  /** Index of the heading. */
  readonly at: number;
  readonly level: number;
  /** Index of the last cell of the section: the one before the next heading of the same or a higher level. */
  readonly end: number;
}

/** The section of the heading at index `at`: every cell after it until a heading of its level or above. */
export function sectionAt(rows: readonly Row[], at: number): Section | undefined {
  const row = rows[at];
  const level = row === undefined ? undefined : headingLevel(row.cell);
  if (level === undefined) return undefined;
  let end = at;
  for (let next = at + 1; next < rows.length; next++) {
    const candidate = rows[next];
    const deeper = candidate === undefined ? undefined : headingLevel(candidate.cell);
    if (deeper !== undefined && deeper <= level) break;
    end = next;
  }
  return { at, level, end };
}

/**
 * The cells a collapsed heading hides, with the heading that hides each (the outermost one). A collapsed heading inside a
 * collapsed section hides nothing of its own: the outer one does. Cells keep their place; nothing is removed.
 */
export function hiding(rows: readonly Row[]): Map<string, string> {
  const hidden = new Map<string, string>();
  let owner: { key: string; level: number } | undefined;
  for (const row of rows) {
    const level = headingLevel(row.cell);
    if (owner !== undefined && level !== undefined && level <= owner.level) owner = undefined;
    if (owner !== undefined) hidden.set(row.key, owner.key);
    else if (level !== undefined && headingCollapsed(row.cell)) owner = { key: row.key, level };
  }
  return hidden;
}

/** The keys of the cells that are not shown. */
export const hiddenKeys = (rows: readonly Row[]): ReadonlySet<string> =>
  new Set(hiding(rows).keys());

/** How many cells each collapsed heading hides, by the heading's key. */
export function hiddenCounts(rows: readonly Row[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const owner of hiding(rows).values()) counts.set(owner, (counts.get(owner) ?? 0) + 1);
  return counts;
}

/** Index of the last cell of the block that starts at `at`: the section when the cell is a collapsed heading, else the cell. */
export function blockEnd(rows: readonly Row[], at: number): number {
  const row = rows[at];
  if (row === undefined || !headingCollapsed(row.cell)) return at;
  return sectionAt(rows, at)?.end ?? at;
}

/** A selection that takes in what its last cell hides: a collapsed heading is its whole section for every operation. */
export function widen(rows: readonly Row[], sel: Sel): Sel {
  const last = rows.findIndex((row) => row.key === sel.to);
  if (last < 0) return sel;
  const end = rows[blockEnd(rows, last)];
  return end === undefined || end.key === sel.to ? sel : { ...sel, to: end.key };
}

/** ←: the heading above, the nearest of a level at or above this one (any level, from a cell that is not a heading). */
export function headingAbove(rows: readonly Row[], at: number): number | undefined {
  const level = rows[at] === undefined ? undefined : headingLevel((rows[at] as Row).cell);
  for (let index = at - 1; index >= 0; index--) {
    const found = rows[index] === undefined ? undefined : headingLevel((rows[index] as Row).cell);
    if (found !== undefined && (level === undefined || found <= level)) return index;
  }
  return undefined;
}

/** →: the next heading below, of a level at or above this one (any level, from a cell that is not a heading). */
export function headingBelow(rows: readonly Row[], at: number): number | undefined {
  const level = rows[at] === undefined ? undefined : headingLevel((rows[at] as Row).cell);
  for (let index = at + 1; index < rows.length; index++) {
    const found = rows[index] === undefined ? undefined : headingLevel((rows[index] as Row).cell);
    if (found !== undefined && (level === undefined || found <= level)) return index;
  }
  return undefined;
}

/**
 * The cell the selection moves to on a heading key, or nothing when this key does not move it. Collapsing and expanding are
 * operations on the active heading (`setCollapsed`); this answers whether the key is one of them or a move.
 */
export function headingKey(
  rows: readonly Row[],
  active: string,
  side: "left" | "right",
): { collapse: boolean } | { go: string } | undefined {
  const at = rows.findIndex((row) => row.key === active);
  const row = rows[at];
  if (row === undefined) return undefined;
  const heading = headingLevel(row.cell) !== undefined;
  const collapsed = headingCollapsed(row.cell);
  if (side === "left" && heading && !collapsed) return { collapse: true };
  if (side === "right" && heading && collapsed) return { collapse: false } as { collapse: boolean };
  const to = side === "left" ? headingAbove(rows, at) : headingBelow(rows, at);
  const target = to === undefined ? undefined : rows[to];
  return target === undefined ? undefined : { go: target.key };
}

/** ←, → and the chevron: the heading collapses or expands its section. Only the active cell, and only a heading. */
export function setCollapsed(collapsed: boolean): Op {
  return (rows, sel) => {
    const at = rows.findIndex((row) => row.key === sel.active);
    const row = rows[at];
    if (row === undefined || headingLevel(row.cell) === undefined) return undefined;
    const cell = withHeadingCollapsed(row.cell, collapsed);
    if (cell === row.cell) return undefined;
    return { rows: rows.map((one, index) => (index === at ? { ...one, cell } : one)), sel };
  };
}

/**
 * Ctrl+Shift+← / Ctrl+Shift+→ (JupyterLab's `collapse-all-headings` / `expand-all-headings`): every heading of the notebook collapses or
 * expands, in one step for Z. The selection stays where it is, unless it ends up under a collapsed heading: then it is that heading
 * (the outermost one), so that the cell with the keyboard is always one that is shown.
 */
export function setAllCollapsed(collapsed: boolean): Op {
  return (rows, sel) => {
    let changed = false;
    const next = rows.map((row) => {
      if (headingLevel(row.cell) === undefined) return row;
      const cell = withHeadingCollapsed(row.cell, collapsed);
      if (cell === row.cell) return row;
      changed = true;
      return { ...row, cell };
    });
    if (!changed) return undefined;
    const owners = hiding(next);
    const owner = owners.get(sel.active) ?? owners.get(sel.from) ?? owners.get(sel.to);
    return {
      rows: next,
      sel: owner === undefined ? sel : { active: owner, from: owner, to: owner },
    };
  };
}

/**
 * `O`: the outputs of the selected code cells that have any go, or come back. When every one of them is hidden they all come back;
 * otherwise they are all hidden, so one key press always leaves the selection in one state.
 */
export const toggleOutputs: Op = (rows, sel) => {
  const first = rows.findIndex((row) => row.key === sel.from);
  const last = rows.findIndex((row) => row.key === sel.to);
  if (first < 0 || last < first) return undefined;
  const mine = rows
    .slice(first, last + 1)
    .filter(
      (row) =>
        row.cell.cell_type === "code" &&
        (outputsOf(row.cell).length > 0 || outputsHidden(row.cell)),
    );
  if (mine.length === 0) return undefined;
  const hide = !mine.every((row) => outputsHidden(row.cell));
  const keys = new Set(mine.map((row) => row.key));
  const next = rows.map((row) =>
    keys.has(row.key) ? { ...row, cell: withOutputsHidden(row.cell, hide) } : row,
  );
  return { rows: next, sel };
};
