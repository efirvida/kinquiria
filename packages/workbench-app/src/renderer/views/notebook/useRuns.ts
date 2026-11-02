import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useReducer, useRef } from "react";
import { messageOf, useBridge, useEvent } from "../../bridge/bridge";
import {
  begin,
  changePath,
  endsEmpty,
  entryOf,
  forget,
  isLive,
  newTable,
  outputArrived,
  type RunEntry,
  runAnswered,
  runDone,
} from "./runTable";
import type { CellRef, NbOutput, Phase, Row, RunInfo } from "./types";

/** Where a cell is in the file that was just saved: its place, and its id if it has one. */
export interface SavedCell {
  index: number;
  id: string | undefined;
}

/** What the runs need of the open notebook. */
export interface RunSink {
  appendOutput(ref: CellRef, output: NbOutput, first: boolean): void;
  settleEmpty(ref: CellRef): void;
  /** A run ended: its outputs are saved (ADR-0051). */
  saveOutputs(): void;
  /** Writes the notebook as shown unless nothing is unsaved; the saved place of this row, or nothing if it could not be saved. */
  saveForRun(key: string): Promise<SavedCell | undefined>;
}

/** A run is found by its cell's `id`; a cell from an older file has none and is found by the view's key. */
export const refOf = (row: Row): CellRef =>
  row.cell.id === undefined ? { key: row.key } : { id: row.cell.id };

type RunStart = Methods["notebook.run"]["result"];
const isUnavailable = (result: RunStart): result is Extract<RunStart, { status: string }> =>
  "status" in result;

/**
 * Runs and their streamed outputs. A run saves the notebook first (ADR-0051) and runs the cell
 * as saved, by id or, for a cell with none, by its place in the file.
 */
export function useRuns(path: string | undefined, sink: RunSink) {
  const bridge = useBridge();
  const table = useRef(newTable());
  const [, render] = useReducer((count: number) => count + 1, 0);
  const latest = useRef({ sink, path });
  useEffect(() => {
    latest.current = { sink, path };
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: another notebook starts with no runs
  useEffect(() => {
    changePath(table.current);
    render();
  }, [path]);

  const finish = useCallback((entry: RunEntry, status: Phase) => {
    entry.phase = status;
    if (endsEmpty(entry, status)) latest.current.sink.settleEmpty(entry.ref);
    latest.current.sink.saveOutputs();
    render();
  }, []);

  useEvent("notebook.output", ({ runId, cellId, output }) => {
    const arrived = outputArrived(table.current, runId, cellId);
    if (!arrived) return;
    latest.current.sink.appendOutput(arrived.entry.ref, output, arrived.first);
    render();
  });

  useEvent("notebook.run.done", ({ runId, status }) => {
    const entry = runDone(table.current, runId, status);
    if (entry) finish(entry, status);
  });

  const cancelRun = useCallback(
    (entry: RunEntry, runId: string) => {
      bridge.request("notebook.cancel", { runId }).catch((error: unknown) => {
        if (!isLive(table.current, entry)) return;
        entry.message = messageOf(error);
        render();
      });
    },
    [bridge],
  );

  const run = useCallback(
    async (row: Row) => {
      const target = latest.current.path;
      const ref = refOf(row);
      if (target === undefined || entryOf(table.current, target, ref)?.phase === "running") return;
      const saved = await latest.current.sink.saveForRun(row.key);
      // The person may have opened another notebook while it saved: that run is not theirs now.
      if (!saved || latest.current.path !== target) return;
      const entry = begin(table.current, target, ref, saved.id ?? String(saved.index));
      if (!entry) return;
      render();
      try {
        const result = await bridge.request(
          "notebook.run",
          saved.id === undefined
            ? { path: target, cellIndex: saved.index }
            : { path: target, cellId: saved.id },
        );
        if (!isLive(table.current, entry)) {
          if (entry.discarded && !isUnavailable(result)) cancelRun(entry, result.runId);
          return;
        }
        if (isUnavailable(result)) {
          entry.phase = "unavailable";
          entry.message = result.reason;
        } else {
          const ended = runAnswered(table.current, entry, result.runId);
          if (ended !== undefined) finish(entry, ended);
        }
      } catch (error) {
        if (!isLive(table.current, entry)) return;
        entry.phase = "failed";
        entry.message = messageOf(error);
      }
      render();
    },
    [bridge, cancelRun, finish],
  );

  const cancel = useCallback(
    (row: Row) => {
      const entry = entryOf(table.current, latest.current.path ?? "", refOf(row));
      if (entry?.runId === undefined) return;
      delete entry.message;
      cancelRun(entry, entry.runId);
      render();
    },
    [cancelRun],
  );

  /** The row is deleted: its run is cancelled and its state goes with it. */
  const discard = useCallback(
    (row: Row) => {
      const entry = entryOf(table.current, latest.current.path ?? "", refOf(row));
      if (!entry) return;
      forget(table.current, entry);
      if (entry.phase === "running") {
        entry.discarded = true;
        if (entry.runId !== undefined) cancelRun(entry, entry.runId);
      }
      render();
    },
    [cancelRun],
  );

  const running = [...table.current.entries.values()].some((entry) => entry.phase === "running");
  // Interrupt asks the server to cancel, so a run whose id has not come back yet cannot be interrupted.
  const interruptible = [...table.current.entries.values()].some(
    (entry) => entry.phase === "running" && entry.runId !== undefined,
  );
  /** The kernel's Interrupt (ADR-0053): cancels every run of this notebook that is running, as each cell's own Cancel does. */
  const interrupt = useCallback(() => {
    for (const entry of table.current.entries.values()) {
      if (entry.phase !== "running" || entry.runId === undefined) continue;
      delete entry.message;
      cancelRun(entry, entry.runId);
    }
    render();
  }, [cancelRun]);
  // A snapshot that stays the same object while the run does not change, so a cell can be memoised on it.
  const shown = useRef(new WeakMap<RunEntry, RunInfo>());
  const of = (row: Row): RunInfo | undefined => {
    const entry = path === undefined ? undefined : entryOf(table.current, path, refOf(row));
    if (!entry) return undefined;
    const last = shown.current.get(entry);
    if (
      last?.phase === entry.phase &&
      last.runId === entry.runId &&
      last.received === entry.received &&
      last.message === entry.message
    )
      return last;
    const { phase, runId, received, message } = entry;
    const info: RunInfo = {
      phase,
      received,
      ...(runId === undefined ? {} : { runId }),
      ...(message === undefined ? {} : { message }),
    };
    shown.current.set(entry, info);
    return info;
  };
  return { of, running, interruptible, interrupt, run, cancel, discard };
}
