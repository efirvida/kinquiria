import { baseName, dirName } from "../../ui/paths.ts";
import type { Entry } from "./types.ts";

export interface Move {
  readonly from: string;
  readonly to: string;
}

/** It is that file, or something in that folder. */
export const isIn = (path: string, one: string): boolean =>
  one === path || one.startsWith(`${path}/`);

/** Without what is inside a folder that is there too: it goes with it. */
export const outermost = (paths: readonly string[]): string[] =>
  paths.filter((path) => !paths.some((other) => other !== path && isIn(other, path)));

/** What is dropped or pasted on a row goes in its folder: the folder itself, or the one of the file. */
export const folderOf = (entry: Pick<Entry, "path" | "kind"> | undefined): string =>
  entry === undefined ? "" : entry.kind === "dir" ? entry.path : dirName(entry.path);

/** The moves that put these in a folder. None for what is there already, nor for a folder and what it is in. */
export const movesInto = (paths: readonly string[], dir: string): Move[] =>
  outermost(paths).flatMap((from) =>
    dirName(from) === dir || dir === from || dir.startsWith(`${from}/`)
      ? []
      : [{ from, to: dir === "" ? baseName(from) : `${dir}/${baseName(from)}` }],
  );
