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

/** A new folder is the first of its folder, and a new file goes after the folders. Nothing while the row is not there yet. */
export function namingRow(rows: readonly Row[], place: NamingPlace): NamingRow | undefined {
  if ("path" in place) {
    const index = rows.findIndex(({ entry }) => entry.path === place.path);
    const row = rows[index];
    if (row === undefined) return undefined;
    return { index, level: row.level, folder: row.entry.kind === "dir", instead: true };
  }
  const { dir, folder } = place;
  const parent = dir === "" ? -1 : rows.findIndex(({ entry }) => entry.path === dir);
  if (dir !== "" && parent < 0) return undefined;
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
