import { useEffect, useSyncExternalStore } from "react";
import type { ViewStatus } from "./StatusBar";

/**
 * Status items a view publishes for the bar while it is on screen, without the shell passing them down: the Files
 * view says what its open file is (files.html). Only one view publishes at a time; leaving clears them.
 */
let current: ViewStatus | undefined;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

/** The published status, for the status bar. */
export function usePublishedStatus(): ViewStatus | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}

/** Publish `status` while the calling view is mounted; `key` changes when its content does. */
export function usePublishStatus(status: ViewStatus, key: string): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the content of `status`.
  useEffect(() => {
    current = status;
    emit();
  }, [key]);
  useEffect(
    () => () => {
      current = undefined;
      emit();
    },
    [],
  );
}
