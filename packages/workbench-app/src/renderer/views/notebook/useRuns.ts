import { useEffect, useReducer, useRef } from "react";
import { messageOf, useBridge, useEvent } from "../../bridge/bridge";
import type { NbOutput, Row } from "./types";

export type Phase = "running" | "ok" | "error" | "cancelled" | "unavailable" | "failed";

/** A cell's latest run, as far as this view knows. */
export interface RunInfo {
  phase: Phase;
  runId?: string;
  received: number;
  message?: string;
}

/** Runs are found by the cell's `id`; a cell from an older file has none and is found by the view's key. */
export const runKey = (row: Row): string => row.cell.id ?? row.key;

/**
 * Runs and their streamed outputs. The events and the answer to `notebook.run` can arrive in
 * either order, so a run is matched by cell until its id is known, and a run that ended before its
 * answer is remembered until the answer names it.
 */
export function useRuns(
  path: string | undefined,
  sink: {
    appendOutput(cellId: string, output: NbOutput, first: boolean): void;
    settleEmpty(cellId: string): void;
  },
) {
  const bridge = useBridge();
  const runs = useRef(new Map<string, RunInfo>());
  const early = useRef(new Map<string, Phase>());
  const [, render] = useReducer((count: number) => count + 1, 0);
  const latest = useRef(sink);
  useEffect(() => {
    latest.current = sink;
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: another notebook starts with no runs
  useEffect(() => {
    runs.current.clear();
    early.current.clear();
    render();
  }, [path]);

  const finish = (key: string, info: RunInfo, status: Phase) => {
    info.phase = status;
    if (info.received === 0 && status !== "cancelled") latest.current.settleEmpty(key);
    render();
  };

  useEvent("notebook.output", ({ runId, cellId, output }) => {
    const info = runs.current.get(cellId);
    if (info?.phase !== "running") return;
    if (info.runId !== undefined && info.runId !== runId) return;
    info.runId = runId;
    latest.current.appendOutput(cellId, output, info.received === 0);
    info.received++;
    render();
  });

  useEvent("notebook.run.done", ({ runId, status }) => {
    const found = [...runs.current.entries()].find(([, info]) => info.runId === runId);
    if (found) finish(found[0], found[1], status);
    else early.current.set(runId, status);
  });

  const run = async (row: Row) => {
    const key = runKey(row);
    if (path === undefined || runs.current.get(key)?.phase === "running") return;
    const info: RunInfo = { phase: "running", received: 0 };
    runs.current.set(key, info);
    if (row.cell.id === undefined) {
      info.phase = "failed";
      info.message =
        "This cell has no id, so it cannot be run: older notebook files give cells none.";
      render();
      return;
    }
    render();
    try {
      const result = await bridge.request("notebook.run", { path, cellId: row.cell.id });
      if ("status" in result) {
        info.phase = "unavailable";
        info.message = result.reason;
      } else {
        info.runId ??= result.runId;
        const ended = early.current.get(result.runId);
        if (ended !== undefined) {
          early.current.delete(result.runId);
          finish(key, info, ended);
        }
      }
    } catch (error) {
      info.phase = "failed";
      info.message = messageOf(error);
    }
    render();
  };

  const cancel = (row: Row) => {
    const runId = runs.current.get(runKey(row))?.runId;
    if (runId !== undefined) bridge.request("notebook.cancel", { runId }).catch(() => undefined);
  };

  return {
    of: (row: Row): RunInfo | undefined => runs.current.get(runKey(row)),
    running: [...runs.current.values()].some((info) => info.phase === "running"),
    run,
    cancel,
  };
}
