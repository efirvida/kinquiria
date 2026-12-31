import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf, refusalOf, useBridge } from "../../bridge/bridge";
import { dirName, type Entry, type Vcs } from "./types";

export interface Row {
  entry: Entry;
  level: number;
  position: number;
  siblings: number;
  expanded: boolean;
}

/** The files the build writes: the folder of the preprocessor, and a file that carries the application's mark. */
export const isGenerated = (entry: Pick<Entry, "kind" | "name" | "generated">): boolean =>
  entry.generated === true || (entry.kind === "dir" && entry.name === "kq-generated");

/** Of the entries of a folder, the ones shown. */
export const shownEntries = (
  entries: readonly Entry[],
  view: { readonly extra: boolean; readonly onlyChanged: boolean },
): readonly Entry[] =>
  entries.filter(
    (entry) =>
      (view.extra || !isGenerated(entry)) && (!view.onlyChanged || entry.status !== undefined),
  );

/** The visible rows, depth first: a dir shows its children only while it is expanded and read. */
function flatten(
  listings: Readonly<Record<string, readonly Entry[]>>,
  expanded: ReadonlySet<string>,
  view: { readonly extra: boolean; readonly onlyChanged: boolean },
  dir = "",
  level = 1,
): Row[] {
  const entries = shownEntries(listings[dir] ?? [], view);
  return entries.flatMap((entry, index) => {
    // Looking only for what changed, the folders on the way to it are open.
    const open =
      entry.kind === "dir" &&
      (expanded.has(entry.path) || (view.onlyChanged && entry.status === "modified"));
    const row: Row = {
      entry,
      level,
      position: index + 1,
      siblings: entries.length,
      expanded: open,
    };
    return open ? [row, ...flatten(listings, expanded, view, entry.path, level + 1)] : [row];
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
  const [changed, setChanged] = useState(0);
  const [extra, setExtra] = useState(false);
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [error, setError] = useState<string>();
  /** What kind of refusal it is. */
  const [code, setCode] = useState<string>();
  const [ready, setReady] = useState(false);
  const open = useRef(expanded);
  useEffect(() => {
    open.current = expanded;
  });

  /** The number of the last reading asked for, and of the last one shown of each folder. */
  const asked = useRef(0);
  const shown = useRef(new Map<string, number>());
  /** The folders that were read once. */
  const known = useRef(new Set<string>());

  /** `quiet`: nobody asked for it, so what is on the screen stays when it cannot be read. */
  const load = useCallback(
    (dir: string, quiet = false) => {
      const mine = ++asked.current;
      /** Several readings of a folder may be on their way: an older one that comes late does not bring back what is gone. */
      const isLate = () => {
        if (mine < (shown.current.get(dir) ?? 0)) return true;
        shown.current.set(dir, mine);
        return false;
      };
      return bridge
        .request("files.tree", {
          ...(dir === "" ? {} : { dir }),
          ...(extra ? { includeHidden: true } : {}),
        })
        .then(
          (result) => {
            if (isLate()) return;
            known.current.add(dir);
            setListings((current) => ({ ...current, [dir]: result.entries }));
            setVcs(result.vcs);
            setChanged(result.changed);
            setError(undefined);
            setCode(undefined);
            setReady(true);
          },
          (failure: unknown) => {
            if (isLate()) return;
            const isGone = refusalOf(failure).code === "not_found";
            if (dir === "") {
              if (quiet) return;
              setError(messageOf(failure));
              return setCode(refusalOf(failure).code);
            }
            // What was read and does not answer now stays as it was: the root says what is wrong.
            if (!isGone && known.current.has(dir)) return;
            // The dir is gone: drop it from the view instead of reporting an error nobody asked for.
            setExpanded((current) => new Set([...current].filter((path) => path !== dir)));
          },
        );
    },
    [bridge, extra],
  );

  // On the first render, and again with every open folder when what is asked for changes (the hidden files).
  useEffect(() => {
    for (const dir of ["", ...open.current]) void load(dir);
  }, [load]);

  // Looking only for what changed: the folders that hold it are read, one level after the other.
  useEffect(() => {
    if (!onlyChanged) return;
    for (const entry of Object.values(listings).flat())
      if (entry.kind === "dir" && entry.status === "modified" && !(entry.path in listings))
        void load(entry.path);
  }, [onlyChanged, listings, load]);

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
      // Its old row goes at once, and no reading asked for before this brings it back.
      shown.current.set(dirName(from), ++asked.current);
      setListings((current) =>
        Object.fromEntries(
          Object.entries(current)
            .filter(([dir]) => dir !== from && !dir.startsWith(`${from}/`))
            .map(([dir, entries]) => [dir, entries.filter(({ path }) => path !== from)]),
        ),
      );
      void load(dirName(to));
      void load(dirName(from));
    },
    [load],
  );

  /** Open every folder on the way to a path, so that its row is there. */
  const reveal = useCallback(
    (path: string) => {
      const parts = path.split("/").slice(0, -1);
      for (let depth = 1; depth <= parts.length; depth++) expand(parts.slice(0, depth).join("/"));
    },
    [expand],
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

  return {
    rows: flatten(listings, expanded, { extra, onlyChanged }),
    vcs,
    /** What changed in the project since the last snapshot. */
    changed,
    /** The hidden and the generated files are shown. */
    extra,
    setExtra,
    onlyChanged,
    setOnlyChanged,
    error,
    code,
    ready,
    expand,
    collapse,
    foldAll: () => setExpanded(new Set()),
    refresh,
    rename,
    reveal,
    /** Read the root and every folder that is open again (Read the folder again). */
    reload: () => void Promise.all(["", ...open.current].map((dir) => load(dir))),
    /** The same with nobody asking for it: it can fail and nothing changes on the screen. */
    follow: () => Promise.all(["", ...open.current].map((dir) => load(dir, true))),
  };
}
