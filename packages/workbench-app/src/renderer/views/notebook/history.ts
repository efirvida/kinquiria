import type { Row } from "../../outputs/types";
import type { Sel } from "./cellops";

/** One cell operation: the cells before and after it, and where the selection was. */
export interface Entry {
  readonly before: readonly Row[];
  readonly after: readonly Row[];
  readonly selBefore: Sel | undefined;
  readonly selAfter: Sel | undefined;
}

/**
 * The cells that undo (or redo) leaves: the order and the cells of `to`, except that a cell the operation
 * did not touch (the same object in `from` and in `to`) is taken as it is now, so a later edit or a later run's
 * outputs are not lost. A cell the operation did change or removed comes back as it was, with its id, its
 * outputs and its run record.
 */
export function reapply(current: readonly Row[], from: readonly Row[], to: readonly Row[]): Row[] {
  const now = new Map(current.map((row) => [row.key, row]));
  const was = new Map(from.map((row) => [row.key, row]));
  return to.map((row) => (was.get(row.key) === row ? (now.get(row.key) ?? row) : row));
}

const LIMIT = 200;

/** Undo and redo of cell operations (Z and Shift+Z): text edits belong to the editor's own history. */
export class History {
  private past: Entry[] = [];
  private future: Entry[] = [];

  /** A new operation: what was undone can no longer be redone. */
  record(entry: Entry): void {
    this.past.push(entry);
    if (this.past.length > LIMIT) this.past.shift();
    this.future = [];
  }

  clear(): void {
    this.past = [];
    this.future = [];
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  undo(current: readonly Row[]): { rows: Row[]; sel: Sel | undefined } | undefined {
    const entry = this.past.pop();
    if (entry === undefined) return undefined;
    this.future.push(entry);
    return { rows: reapply(current, entry.after, entry.before), sel: entry.selBefore };
  }

  redo(current: readonly Row[]): { rows: Row[]; sel: Sel | undefined } | undefined {
    const entry = this.future.pop();
    if (entry === undefined) return undefined;
    this.past.push(entry);
    return { rows: reapply(current, entry.before, entry.after), sel: entry.selAfter };
  }
}
