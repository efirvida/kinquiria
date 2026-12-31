import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useReducer, useRef } from "react";
import { messageOf, useBridge, useEvent } from "../../bridge/bridge";
import type { CellRef, NbOutput, Phase, Row, RunInfo } from "../../outputs/types";
import type { SavedCell } from "./document";
import type { RunRecord } from "./runrecord";
import {
  begin,
  clearAsked,
  dropPath,
  endsEmpty,
  entryOf,
  forget,
  inputAsked,
  isLive,
  isWaiting,
  movePaths,
  newTable,
  outputArrived,
  type RunEntry,
  runAnswered,
  runDone,
} from "./runTable";
import { textMark } from "./textmark";

export type { SavedCell };

/** What the runs need of a notebook they write into. */
export interface RunSink {
  appendOutput(ref: CellRef, output: NbOutput, first: boolean): void;
  clearOutputs(ref: CellRef): void;
  settleEmpty(ref: CellRef): void;
  /** A run ended and reported its count and use: the cell keeps them. */
  recordRun(ref: CellRef, record: RunRecord): void;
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
 * Runs and their streamed outputs, of every open notebook: each run writes into its own notebook
 * (`sinkOf`) whichever tab is shown. A run saves the notebook first (ADR-0051) and runs the cell
 * as saved, by id or, for a cell with none, by its place in the file.
 */
export function useRuns(path: string | undefined, sinkOf: (path: string) => RunSink | undefined) {
  const bridge = useBridge();
  const table = useRef(newTable());
  const [, render] = useReducer((count: number) => count + 1, 0);
  const latest = useRef({ sinkOf, path });
  useEffect(() => {
    latest.current = { sinkOf, path };
  });

  // Whoever waits for a run to end (Run all) is answered when its entry leaves "running".
  const waiters = useRef(new Map<RunEntry, (phase: Phase) => void>());
  const settle = useCallback((entry: RunEntry, phase: Phase) => {
    const waiting = waiters.current.get(entry);
    waiters.current.delete(entry);
    waiting?.(phase);
  }, []);

  // What a finished run reported, until the run's entry is known (the end can come before the answer).
  const reports = useRef(new Map<string, RunRecord>());

  const finish = useCallback(
    (entry: RunEntry, status: Phase) => {
      entry.phase = status;
      settle(entry, status);
      // The run's own notebook, shown or not: its outputs are saved there (ADR-0051, decision 4).
      const sink = latest.current.sinkOf(entry.path);
      if (endsEmpty(entry, status)) sink?.settleEmpty(entry.ref);
      const report = entry.runId === undefined ? undefined : reports.current.get(entry.runId);
      if (report !== undefined && entry.runId !== undefined) {
        reports.current.delete(entry.runId);
        sink?.recordRun(entry.ref, {
          ...report,
          at: new Date().toISOString(),
          ...(entry.source === undefined ? {} : { source: entry.source }),
        });
      }
      sink?.saveOutputs();
      render();
    },
    [settle],
  );

  useEvent("notebook.output", ({ runId, cellId, output }) => {
    const arrived = outputArrived(table.current, runId, cellId);
    if (!arrived) return;
    latest.current
      .sinkOf(arrived.entry.path)
      ?.appendOutput(arrived.entry.ref, output, arrived.first);
    render();
  });

  useEvent("notebook.output.clear", ({ runId, cellId, wait }) => {
    const entry = clearAsked(table.current, runId, cellId);
    if (!entry) return;
    if (!wait) latest.current.sinkOf(entry.path)?.clearOutputs(entry.ref);
    render();
  });

  useEvent("notebook.input.request", ({ runId, cellId, prompt, password }) => {
    if (inputAsked(table.current, runId, cellId, { prompt, password })) render();
  });

  useEvent("notebook.run.done", ({ runId, status, executionCount, usage, files }) => {
    if (usage !== undefined)
      reports.current.set(runId, {
        ...(executionCount === undefined ? {} : { executionCount }),
        usage,
        ...(files === undefined ? {} : { files }),
      });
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

  /** Starts a cell's run once the notebook is saved; the entry it began, or nothing if none began. */
  const start = useCallback(
    async (row: Row): Promise<RunEntry | undefined> => {
      const target = latest.current.path;
      const ref = refOf(row);
      if (target === undefined || entryOf(table.current, target, ref)?.phase === "running")
        return undefined;
      const saved = await latest.current.sinkOf(target)?.saveForRun(row.key);
      // The tab may have been closed while it saved: that run is not theirs now.
      if (!saved || latest.current.sinkOf(target) === undefined) return undefined;
      const entry = begin(table.current, target, ref, saved.id ?? String(saved.index));
      if (!entry) return undefined;
      entry.source = textMark(saved.text);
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
          return entry;
        }
        if (isUnavailable(result)) {
          entry.phase = "unavailable";
          entry.message = result.reason;
          settle(entry, "unavailable");
        } else {
          const ended = runAnswered(table.current, entry, result.runId);
          if (ended !== undefined) finish(entry, ended);
        }
      } catch (error) {
        if (!isLive(table.current, entry)) return entry;
        entry.phase = "failed";
        entry.message = messageOf(error);
        settle(entry, "failed");
      }
      render();
      return entry;
    },
    [bridge, cancelRun, finish, settle],
  );

  const run = useCallback(
    async (row: Row) => {
      await start(row);
    },
    [start],
  );

  /** Runs a cell as its own Run does and answers how the run ended; nothing when it did not start. */
  const runToEnd = useCallback(
    async (row: Row): Promise<Phase | undefined> => {
      const entry = await start(row);
      if (entry === undefined) return undefined;
      if (entry.phase !== "running") return entry.phase;
      return new Promise<Phase>((resolve) => waiters.current.set(entry, resolve));
    },
    [start],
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
        settle(entry, "cancelled");
      }
      render();
    },
    [cancelRun, settle],
  );

  /** The shown notebook's runs; another tab's runs go on without showing here. */
  const ofShown = () => [...table.current.entries.values()].filter((entry) => entry.path === path);
  const running = ofShown().some((entry) => entry.phase === "running");
  // Interrupt asks the server to cancel, so a run whose id has not come back yet cannot be interrupted.
  const interruptible = ofShown().some(
    (entry) => entry.phase === "running" && entry.runId !== undefined,
  );
  /** The kernel's Interrupt (ADR-0053): cancels every run of this notebook that is running, as each cell's own Cancel does. */
  const interrupt = useCallback(() => {
    for (const entry of table.current.entries.values()) {
      if (entry.path !== latest.current.path) continue;
      if (entry.phase !== "running" || entry.runId === undefined) continue;
      delete entry.message;
      cancelRun(entry, entry.runId);
    }
    render();
  }, [cancelRun]);
  /** The tab is closed: its runs are cancelled and forgotten, as a deleted row's is. */
  const closeNotebook = useCallback(
    (closed: string) => {
      for (const entry of dropPath(table.current, closed)) {
        if (entry.phase !== "running") continue;
        entry.discarded = true;
        if (entry.runId !== undefined) cancelRun(entry, entry.runId);
        settle(entry, "cancelled");
      }
      render();
    },
    [cancelRun, settle],
  );
  const moved = useCallback((after: (path: string) => string) => {
    movePaths(table.current, after);
    render();
  }, []);
  const runningIn = (path: string): boolean =>
    [...table.current.entries.values()].some(
      (entry) => entry.path === path && entry.phase === "running",
    );
  // A snapshot that stays the same object while the run does not change, so a cell can be memoised on it.
  const shown = useRef(new WeakMap<RunEntry, RunInfo>());
  /** `held`: its kernel did not begin yet, so the cell waits too. */
  const of = (row: Row, held = false): RunInfo | undefined => {
    const entry = path === undefined ? undefined : entryOf(table.current, path, refOf(row));
    if (!entry) return undefined;
    const last = shown.current.get(entry);
    const waiting = entry.phase === "running" && (held || isWaiting(table.current, entry));
    if (entry.phase === "running" && !waiting) entry.since ??= Date.now();
    if (
      last?.waiting === (waiting || undefined) &&
      last?.phase === entry.phase &&
      last.runId === entry.runId &&
      last.received === entry.received &&
      last.message === entry.message &&
      last.input === entry.input
    )
      return last;
    const { phase, runId, received, message, input, since } = entry;
    const info: RunInfo = {
      phase,
      received,
      ...(waiting ? { waiting } : {}),
      ...(since === undefined ? {} : { since }),
      ...(runId === undefined ? {} : { runId }),
      ...(message === undefined ? {} : { message }),
      ...(input === undefined ? {} : { input }),
    };
    shown.current.set(entry, info);
    return info;
  };
  return {
    of,
    running,
    interruptible,
    interrupt,
    run,
    runToEnd,
    cancel,
    discard,
    closeNotebook,
    moved,
    runningIn,
  };
}
