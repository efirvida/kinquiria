import { existsSync, type FSWatcher, realpathSync, watch } from "node:fs";
import { resolve } from "node:path";

/**
 * Whether a folder has had changes under it, without looking at its files: one recursive watcher
 * per folder counts the events it sees. A caller takes a mark before it does its expensive work and
 * may trust that work again while `unchanged(mark)` holds. Trust also ends after `TRUST_MS` whatever
 * the watcher says (events can be dropped), and a folder that cannot be watched is never trusted.
 *
 * A writer in this process calls `touchTree` after it changed the folder: the change counts at once,
 * not when the watcher's event arrives on a later turn, so a read that follows a write always sees it.
 * Only changes made by other programs wait for their event.
 *
 * What changed is kept by its path (`changedSince`), so who keeps many files of a folder looks again at those alone.
 */
export const TRUST_MS = 30_000;
/** macOS begins to watch a folder a moment after it is asked for, and never tells what changed in that moment. */
const WARMING_MS = process.platform === "darwin" ? 2_000 : 0;
const MAX_WATCHED = 8;
/** Beyond these, what changed is no longer told by its path: all of it may have. */
const MAX_CHANGES = 50_000;
/** What only the writing of a ledger uses. Node keeps a watcher for each folder, and each transaction makes its own here. By its path from the folder of the ledger. */
export const PASSING = /^ledger[\\/](staging|snapshots|writer\.lock)([\\/]|$)/;

interface Watched {
  readonly watcher: FSWatcher;
  /** When what changes is told for sure: a mark from before is not trusted beyond it. */
  readonly warm: number;
  version: number;
  /** The path of each of the last changes, with `/`; `undefined` when it is not known. The last one made `version`. */
  changes: (string | undefined)[];
}
/** Counts one change. */
function changed(entry: Watched, path: string | undefined): void {
  entry.version++;
  if (entry.changes.length >= MAX_CHANGES) entry.changes = [];
  entry.changes.push(path);
}
const watched = new Map<string, Watched>();

/** A folder reached through a link is the same folder: a write by one of its names is seen by who reads by the other. */
function placeOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

export interface TreeMark {
  /** What was counting then: a folder that is watched anew counts from the beginning. */
  readonly by: object;
  readonly root: string;
  readonly version: number;
  readonly at: number;
}

/**
 * The mark of a folder now, starting to watch it if it is not yet. `undefined`: it cannot be watched. `since`: only what
 * changed after that mark is looked at now, so the trust in the rest is not renewed.
 */
export function treeMark(rootPath: string, since?: TreeMark): TreeMark | undefined {
  const root = placeOf(rootPath);
  let entry = watched.get(root);
  if (entry === undefined) {
    // A folder that is not there cannot be watched (the platform may only report that later).
    if (!existsSync(root)) return undefined;
    try {
      const fresh: Watched = {
        // `persistent: false`: the watcher never keeps the process alive.
        watcher: watch(
          root,
          { recursive: true, persistent: false, ignore: PASSING },
          (kind, name) => {
            // Node 22 does not know `ignore`, and tells these too.
            if (name === null || !PASSING.test(name)) changed(fresh, name?.replaceAll("\\", "/"));
            // A folder that was removed is let go: on Windows its watcher would go on telling it without end.
            if (kind === "rename" && !existsSync(root)) forget(root);
          },
        ),
        warm: Date.now() + WARMING_MS,
        version: 0,
        changes: [],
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
  return { root, by: entry, version: entry.version, at: since?.at ?? Date.now() };
}

/** True while nothing under the folder changed since the mark and the mark is recent. */
export const unchanged = (mark: TreeMark | undefined): boolean => changedSince(mark)?.size === 0;

/**
 * The paths under the folder, with `/`, that changed since a recent mark: files, and folders when that is all the
 * system tells. `undefined`: it is not known, and any may have.
 */
export function changedSince(mark: TreeMark | undefined): ReadonlySet<string> | undefined {
  if (mark === undefined || Date.now() - mark.at >= TRUST_MS) return undefined;
  const entry = watched.get(mark.root);
  if (entry === undefined || entry !== mark.by) return undefined;
  if (mark.at < entry.warm && Date.now() >= entry.warm) return undefined;
  const count = entry.version - mark.version;
  if (count < 0 || count > entry.changes.length) return undefined;
  // On macOS a folder begins to be watched a moment after it is asked for: one removed in that moment is never told.
  if (!existsSync(mark.root)) {
    forget(mark.root);
    return undefined;
  }
  const paths = new Set<string>();
  for (const path of count === 0 ? [] : entry.changes.slice(-count)) {
    if (path === undefined) return undefined;
    paths.add(path);
  }
  return paths;
}

/** A change this process just made under the folder, in these paths of it when they are known; counts immediately. */
export function touchTree(rootPath: string, paths?: readonly string[]): void {
  const entry = watched.get(placeOf(rootPath));
  if (entry === undefined) return;
  for (const path of paths ?? [undefined]) changed(entry, path?.replaceAll("\\", "/"));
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
