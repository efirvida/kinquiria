import type { Row } from "./useFileTree";

/** What is named in the tree: an entry that is there, or a new one of a folder. */
export type NamingPlace =
  { readonly path: string } | { readonly dir: string; readonly folder: boolean };

/** Where the name is typed: at `index`, in the place of the row that is there or before it. */
export interface NamingRow {
  readonly index: number;
  readonly level: number;
  readonly folder: boolean;
  readonly instead: boolean;
}

/**
 * A new folder is the first of its folder, and a new file goes after the folders. Nothing while the row is not there yet. A
 * folder that is made with its first file is not there at all: the name is typed in the nearest one that is.
 */
export function namingRow(rows: readonly Row[], place: NamingPlace): NamingRow | undefined {
  if ("path" in place) {
    const index = rows.findIndex(({ entry }) => entry.path === place.path);
    const row = rows[index];
    if (row === undefined) return undefined;
    return { index, level: row.level, folder: row.entry.kind === "dir", instead: true };
  }
  const { folder } = place;
  let { dir } = place;
  const rowOf = (path: string) => rows.findIndex(({ entry }) => entry.path === path);
  while (dir !== "" && rowOf(dir) < 0) {
    dir = dir.slice(0, Math.max(0, dir.lastIndexOf("/")));
    const near = rowOf(dir);
    // What a folder holds may still be being read: with nothing under it, nobody knows yet what it lacks.
    if (near >= 0 && (rows[near + 1]?.level ?? 0) <= (rows[near]?.level ?? 0)) return undefined;
  }
  const parent = dir === "" ? -1 : rowOf(dir);
  const level = (rows[parent]?.level ?? 0) + 1;
  let index = parent + 1;
  if (!folder)
    while (index < rows.length) {
      const row = rows[index] as Row;
      if (row.level < level || (row.level === level && row.entry.kind !== "dir")) break;
      index++;
    }
  return { index, level, folder, instead: false };
}
