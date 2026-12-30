/**
 * Looking for new works every week (ADR-0020 decisions 1, 5 and 6; ADR-0074 decision 7): a saved search the person ticked
 * runs again when a week has passed, while the application is open, and at start-up when it was due. It is the same run a
 * person makes, with the same words and the same sources. Nothing enters a library.
 */
import type { SavedSearch } from "@kinquiria/harness";
import { createRegularLook, type Pace } from "./regular-look.js";

const HOUR = 60 * 60 * 1000;
export const WEEK = 7 * 24 * HOUR;
/** A run where some source did not answer is tried again the next day. */
const RETRY = 24 * HOUR;

/** Whether a saved search has to be run now. */
export function isDue(
  { weekly, checkedAt, failure, ts }: Pick<SavedSearch, "weekly" | "checkedAt" | "failure" | "ts">,
  now: number,
): boolean {
  if (weekly !== true) return false;
  if (failure !== undefined && now - Date.parse(failure.at) < RETRY) return false;
  return now - Date.parse(checkedAt ?? ts) >= WEEK;
}

export function createSavedWatch(
  options: Pace & {
    now: () => Date;
    saved(): readonly SavedSearch[];
    run(id: string): Promise<unknown>;
  },
) {
  return createRegularLook({
    ...options,
    /** Runs what is due, one after the other. A search that fails keeps its own failure, and the next ones still run. */
    look: async (closed) => {
      const due = options.saved().filter((search) => isDue(search, options.now().getTime()));
      for (const { id } of due) {
        if (closed()) return;
        await options.run(id).catch(() => undefined);
      }
    },
  });
}
