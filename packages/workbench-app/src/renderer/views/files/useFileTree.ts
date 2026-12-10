import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { dirName, type Entry, type Vcs } from "./types";

export interface Row {
  entry: Entry;
  level: number;
  position: number;
  siblings: number;
  expanded: boolean;
}

/** The visible rows, depth first: a dir shows its children only while it is expanded and read. */
function flatten(
  listings: Readonly<Record<string, readonly Entry[]>>,
  expanded: ReadonlySet<string>,
  dir = "",
  level = 1,
): Row[] {
  const entries = listings[dir] ?? [];
  return entries.flatMap((entry, index) => {
    const open = entry.kind === "dir" && expanded.has(entry.path);
    const row: Row = {
      entry,
      level,
      position: index + 1,
      siblings: entries.length,
      expanded: open,
    };
    return open ? [row, ...flatten(listings, expanded, entry.path, level + 1)] : [row];
  });
}

/**
 * The project tree, read lazily: the root on mount, and one `files.tree` call each time a dir is
 * expanded or the server says something in it changed.
 */
export function useFileTree() {
  const bridge = useBridge();
  const [listings, setListings] = useState<Record<string, readonly Entry[]>>({});
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [vcs, setVcs] = useState<Vcs>();
  const [error, setError] = useState<string>();
  const [ready, setReady] = useState(false);
  const open = useRef(expanded);
  useEffect(() => {
    open.current = expanded;
  });

  const load = useCallback(
    (dir: string) =>
      bridge.request("files.tree", dir === "" ? {} : { dir }).then(
        (result) => {
          setListings((current) => ({ ...current, [dir]: result.entries }));
          setVcs(result.vcs);
          setError(undefined);
          setReady(true);
        },
        (failure: unknown) => {
          if (dir === "") return void setError(messageOf(failure));
          // The dir is gone: drop it from the view instead of reporting an error nobody asked for.
          setExpanded((current) => new Set([...current].filter((path) => path !== dir)));
        },
      ),
    [bridge],
  );

  useEffect(() => {
    void load("");
  }, [load]);

  const expand = useCallback(
    (dir: string) => {
      setExpanded((current) => new Set(current).add(dir));
      void load(dir);
    },
    [load],
  );
  const collapse = useCallback((dir: string) => {
    setExpanded((current) => new Set([...current].filter((path) => path !== dir)));
  }, []);

  /** `from` (a file or a folder) became `to`: the folders that were open under it stay open under the new name. */
  const rename = useCallback(
    (from: string, to: string) => {
      setExpanded(
        (current) =>
          new Set(
            [...current].map((path) =>
              path === from
                ? to
                : path.startsWith(`${from}/`)
                  ? to + path.slice(from.length)
                  : path,
            ),
          ),
      );
      setListings((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([dir]) => dir !== from && !dir.startsWith(`${from}/`)),
        ),
      );
      void load(dirName(to));
      void load(dirName(from));
    },
    [load],
  );

  /** Re-read the root and every expanded dir that holds a changed path (or is one). */
  const refresh = useCallback(
    (paths: readonly string[]) => {
      const dirs = new Set<string>();
      for (const path of paths) {
        for (const dir of [dirName(path), path]) {
          if (dir === "" || open.current.has(dir)) dirs.add(dir);
        }
      }
      for (const dir of dirs) void load(dir);
    },
    [load],
  );

  // What the listed folders say changed: a file, or a folder that is new as a whole (the legend and the status bar).
  const marked = Object.values(listings)
    .flat()
    .filter((entry) => entry.kind === "file" || entry.status === "new");
  const changes = {
    modified: marked.filter((entry) => entry.status === "modified").length,
    new: marked.filter((entry) => entry.status === "new").length,
  };

  return {
    rows: flatten(listings, expanded),
    vcs,
    changes,
    error,
    ready,
    expand,
    collapse,
    refresh,
    rename,
    /** Read the root and every folder that is open again (the Refresh button). */
    reload: () => void Promise.all(["", ...open.current].map((dir) => load(dir))),
  };
}
