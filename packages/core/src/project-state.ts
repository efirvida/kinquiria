import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { keptOutside } from "./kept-files.js";
import { LEGACY_LAYOUT, layoutPath, MIGRATION_JOURNAL } from "./layout.js";

/**
 * What a folder is to the application (ADR-0067 d.2, d.8):
 * - `project`: it has the descriptor in the application's folder;
 * - `legacy`: it has the layout of before ADR-0067 (a `project.yaml` at the root, or `.workbench/`) and no
 *   descriptor of the adopted layout, or it still has kept figures and tables in `artifacts/`, or it has a migration that did
 *   not finish: it needs the migration (L6) and is never written to;
 * - `none`: neither; any folder, to be made a project or left alone.
 */
export type ProjectState = "project" | "legacy" | "none";

const isFile = (path: string) => existsSync(path) && statSync(path).isFile();
const isFolder = (path: string) => existsSync(path) && statSync(path).isDirectory();

export function projectState(root: string): ProjectState {
  // A migration that began and did not finish leaves its journal: the folder is half one layout, half the other,
  // so it waits for the migration to finish (or be undone) before anything else reads it.
  if (isFile(join(root, MIGRATION_JOURNAL))) return "legacy";
  if (isFile(layoutPath(root, "projectFile")))
    return keptOutside(root).length > 0 ? "legacy" : "project";
  if (isFile(join(root, LEGACY_LAYOUT.projectFile))) return "legacy";
  if (isFolder(join(root, LEGACY_LAYOUT.applicationFolder))) return "legacy";
  return "none";
}
