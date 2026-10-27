import { type FSWatcher, watch } from "node:fs";

/**
 * Whether a folder has had changes under it, without looking at its files: one recursive watcher
 * per folder counts the events it sees. A caller takes a mark before it does its expensive work and
 * may trust that work again while `unchanged(mark)` holds. Trust also ends after `TRUST_MS` whatever
 * the watcher says (events can be dropped), and a folder that cannot be watched is never trusted.
 */
export const TRUST_MS = 30_000;
const MAX_WATCHED = 8;

interface Watched {
  readonly watcher: FSWatcher;
  version: number;
}
const watched = new Map<string, Watched>();

export interface TreeMark {
  readonly root: string;
  readonly version: number;
  readonly at: number;
}

/** The mark of a folder now, starting to watch it if it is not yet. `undefined`: it cannot be watched. */
export function treeMark(root: string): TreeMark | undefined {
  let entry = watched.get(root);
  if (entry === undefined) {
    try {
      const fresh: Watched = {
        // `persistent: false`: the watcher never keeps the process alive.
        watcher: watch(root, { recursive: true, persistent: false }, () => {
          fresh.version++;
        }),
        version: 0,
      };
      fresh.watcher.on("error", () => forget(root));
      entry = fresh;
    } catch {
      return undefined;
    }
    watched.set(root, entry);
    // Folders of projects left behind do not pile up watchers.
    if (watched.size > MAX_WATCHED) {
      const oldest = watched.keys().next().value;
      if (oldest !== undefined) forget(oldest);
    }
  }
  return { root, version: entry.version, at: Date.now() };
}

/** True while nothing under the folder changed since the mark and the mark is recent. */
export function unchanged(mark: TreeMark | undefined): boolean {
  if (mark === undefined || Date.now() - mark.at >= TRUST_MS) return false;
  return watched.get(mark.root)?.version === mark.version;
}

function forget(root: string): void {
  const entry = watched.get(root);
  watched.delete(root);
  try {
    entry?.watcher.close();
  } catch {
    // Already closed.
  }
}

/** For tests: stop every watcher. */
export function stopWatching(): void {
  for (const root of [...watched.keys()]) forget(root);
}
