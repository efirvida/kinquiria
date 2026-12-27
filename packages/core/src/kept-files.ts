/**
 * Where the kept figures and tables are (ADR-0067 d.6 as amended on 2026-12-26). They were in `artifacts/`, a folder a
 * person could tidy up and break what rests on them; they are now in the application's folder. A record that cannot be
 * written again (a claim, a run) still names the old place, so whoever reads one asks here.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { ADOPTED_LAYOUT, LEGACY_LAYOUT, layoutRelative } from "./layout.js";

const RECORD = ".artifact.json";

/** Whether a project path is a kept file: these are read from the pages and by the agent, and written by neither. */
export const isKeptFile = (path: string): boolean =>
  posix.dirname(posix.normalize(path)) === layoutRelative("keptOutputs");

/** The path a record names, as it is now: a kept file named in the old folder is the one that moved, once it did. */
export function keptPlace(root: string, path: string): string {
  if (posix.dirname(posix.normalize(path)) !== LEGACY_LAYOUT.keptOutputs) return path;
  const moved = layoutRelative("keptOutputs", posix.basename(path));
  return existsSync(join(root, moved)) ? moved : path;
}

/**
 * The names of the kept files that are still in the old folder. Only what has a record is the application's: the rest of
 * that folder is the person's. A name that is in both places has moved already, and the old one is a copy of the person.
 */
export function keptOutside(root: string): string[] {
  const names = new Set<string>();
  for (const folder of [ADOPTED_LAYOUT.keptOutputRecords, LEGACY_LAYOUT.keptOutputRecords]) {
    let records: string[] = [];
    try {
      records = readdirSync(join(root, folder)).filter((name) => name.endsWith(RECORD));
    } catch {
      continue;
    }
    for (const record of records) {
      let name = record.slice(0, -RECORD.length);
      try {
        const { file } = JSON.parse(readFileSync(join(root, folder, record), "utf8")) as {
          file?: unknown;
        };
        if (typeof file === "string" && file !== "" && !/[\\/]/.test(file)) name = file;
      } catch {
        /* A damaged record: the file it is named after. */
      }
      if (
        existsSync(join(root, LEGACY_LAYOUT.keptOutputs, name)) &&
        !existsSync(join(root, layoutRelative("keptOutputs", name)))
      )
        names.add(name);
    }
  }
  return [...names].sort();
}
