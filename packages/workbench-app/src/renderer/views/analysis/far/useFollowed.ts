import { useCallback, useEffect, useRef } from "react";
import { useEvent } from "../../../bridge/bridge";
import type { Run } from "./FarRuns";

/** What was just done there has a moment to write its files. */
const SOON_MS = 1_500;
/** What prints without end does not have the folders read without end. */
const EVERY_MS = 5_000;

/**
 * Nobody tells what changes in a folder of another computer: it is read again after what may have written in it, which is a run
 * that goes on or ends, the terminal, and Python.
 */
export function useFollowed(folder: string, runs: readonly Run[], read: () => void): void {
  const again = useRef(read);
  again.current = read;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const last = useRef(0);
  const stale = useCallback(() => {
    timer.current ??= setTimeout(
      () => {
        timer.current = undefined;
        last.current = Date.now();
        again.current();
      },
      Math.max(SOON_MS, last.current + EVERY_MS - Date.now()),
    );
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEvent("folders.said", stale);
  useEvent("folders.python", ({ id }) => {
    if (id === folder) stale();
  });
  const states = runs.map(({ id, state }) => `${id} ${state}`).join();
  const known = useRef(states);
  useEffect(() => {
    if (known.current === states) return;
    known.current = states;
    stale();
  }, [states, stale]);
}
