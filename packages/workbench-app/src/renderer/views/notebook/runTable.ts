import type { CellRef, Phase, RunInfo } from "../../outputs/types";

/** A run this view started: which notebook and row it belongs to, and what the server calls its cell. */
export interface RunEntry extends RunInfo {
  path: string;
  readonly ref: CellRef;
  /** The `cellId` its events carry: the cell's id, or the decimal index of a cell that has none. */
  readonly eventCell: string;
  /** The row was deleted before the run's answer: cancel it when the answer names it. */
  discarded?: boolean;
  /** `clear_output(wait=True)`: the next output replaces what the cell shows instead of following it. */
  clearPending?: boolean;
  /** The mark of the text that was sent to run. */
  source?: string;
}

/**
 * The runs of the open notebook. The events and the answer to `notebook.run` can arrive in either
 * order, so a run is matched by cell until its id is known, and a run that ended before its answer
 * is remembered until the answer names it.
 */
export interface RunTable {
  entries: Map<string, RunEntry>;
  early: Map<string, Phase>;
}

export const newTable = (): RunTable => ({ entries: new Map(), early: new Map() });

/** Runs are found by notebook and cell, so one notebook's run is never another's. */
export const entryKey = (path: string, ref: CellRef): string =>
  `${path}\u0000${"id" in ref ? `id:${ref.id}` : `key:${ref.key}`}`;

export const entryOf = (table: RunTable, path: string, ref: CellRef): RunEntry | undefined =>
  table.entries.get(entryKey(path, ref));

/** The row is gone: the run is no longer shown. */
export const forget = (table: RunTable, entry: RunEntry): void => {
  if (isLive(table, entry)) table.entries.delete(entryKey(entry.path, entry.ref));
};

/** Another run of the same notebook was asked for before and has not ended: the kernel has not taken this one yet. */
export function isWaiting(table: RunTable, entry: RunEntry): boolean {
  if (entry.phase !== "running") return false;
  for (const other of table.entries.values()) {
    if (other === entry) return false;
    if (other.path === entry.path && other.phase === "running") return true;
  }
  return false;
}

export const isLive = (table: RunTable, entry: RunEntry): boolean =>
  table.entries.get(entryKey(entry.path, entry.ref)) === entry;

/** Another notebook starts with no runs; an answer that arrives later finds its entry gone. */
export function changePath(table: RunTable): void {
  table.entries.clear();
  table.early.clear();
}

/** Notebooks have other names now: their runs stay theirs, in the order they were asked for. */
export function movePaths(table: RunTable, after: (path: string) => string): void {
  const entries = [...table.entries.values()];
  table.entries.clear();
  for (const entry of entries) {
    entry.path = after(entry.path);
    table.entries.set(entryKey(entry.path, entry.ref), entry);
  }
}

/** The notebook's tab is closed: its runs leave the table, and are returned so the running ones can be cancelled. */
export function dropPath(table: RunTable, path: string): RunEntry[] {
  const dropped = [...table.entries.values()].filter((entry) => entry.path === path);
  for (const entry of dropped) table.entries.delete(entryKey(entry.path, entry.ref));
  return dropped;
}

/** A new run of a cell, unless it is already running. */
export function begin(
  table: RunTable,
  path: string,
  ref: CellRef,
  eventCell: string,
): RunEntry | undefined {
  const key = entryKey(path, ref);
  if (table.entries.get(key)?.phase === "running") return undefined;
  const entry: RunEntry = { phase: "running", received: 0, path, ref, eventCell };
  // The table keeps the order the runs were asked for: the kernel takes them in that order.
  table.entries.delete(key);
  table.entries.set(key, entry);
  return entry;
}

/** The running entry an output belongs to, by its run id once known, else by cell. */
export function matchOutput(table: RunTable, runId: string, cellId: string): RunEntry | undefined {
  const running = [...table.entries.values()].filter((entry) => entry.phase === "running");
  const known = running.find((entry) => entry.runId === runId);
  if (known) return known;
  const entry = running.find(
    (candidate) => candidate.runId === undefined && candidate.eventCell === cellId,
  );
  if (entry) entry.runId = runId;
  return entry;
}

/** An output arrived: the entry it belongs to and whether it is the run's first, or nothing to do. */
export function outputArrived(
  table: RunTable,
  runId: string,
  cellId: string,
): { entry: RunEntry; first: boolean } | undefined {
  const entry = matchOutput(table, runId, cellId);
  if (!entry) return undefined;
  const first = entry.received === 0 || entry.clearPending === true;
  entry.clearPending = false;
  entry.received++;
  return { entry, first };
}

/** A run ended: the entry it was, or nothing if its answer has not come yet (it is remembered). */
export function runDone(table: RunTable, runId: string, status: Phase): RunEntry | undefined {
  const entry = [...table.entries.values()].find((candidate) => candidate.runId === runId);
  if (!entry) {
    table.early.set(runId, status);
    return undefined;
  }
  entry.phase = status;
  entry.input = undefined;
  return entry;
}

/** `notebook.run` answered with a run id: the status it already ended with, if it had. */
export function runAnswered(table: RunTable, entry: RunEntry, runId: string): Phase | undefined {
  entry.runId ??= runId;
  const ended = table.early.get(runId);
  if (ended === undefined) return undefined;
  table.early.delete(runId);
  entry.phase = ended;
  return ended;
}

/** A run that ended having printed nothing leaves its cell with no output, unless it was cancelled. */
export const endsEmpty = (entry: RunEntry, status: Phase): boolean =>
  entry.received === 0 && status !== "cancelled";

/** The running cell asked for a line of input, or it was answered (nothing). */
export function inputAsked(
  table: RunTable,
  runId: string,
  cellId: string,
  asked: { prompt: string; password: boolean } | undefined,
): RunEntry | undefined {
  const entry = matchOutput(table, runId, cellId);
  if (entry) entry.input = asked;
  return entry;
}

/** `clear_output`: now, or (wait) when the next output arrives. */
export function clearAsked(table: RunTable, runId: string, cellId: string): RunEntry | undefined {
  const entry = matchOutput(table, runId, cellId);
  if (entry) {
    entry.clearPending = true;
    entry.received++;
  }
  return entry;
}
