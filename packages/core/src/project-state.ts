import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { LEGACY_LAYOUT, layoutPath } from "./layout.js";

/**
 * What a folder is to the application (ADR-0067 d.2, d.8):
 * - `project`: it has the descriptor in the application's folder;
 * - `legacy`: it has the layout of before ADR-0067 (a `project.yaml` at the root, or `.workbench/`) and no
 *   descriptor of the adopted layout: it needs the migration (L6) and is never written to;
 * - `none`: neither; any folder, to be made a project or left alone.
 */
export type ProjectState = "project" | "legacy" | "none";

const isFile = (path: string) => existsSync(path) && statSync(path).isFile();
const isFolder = (path: string) => existsSync(path) && statSync(path).isDirectory();

export function projectState(root: string): ProjectState {
  if (isFile(layoutPath(root, "projectFile"))) return "project";
  if (isFile(join(root, LEGACY_LAYOUT.projectFile))) return "legacy";
  if (isFolder(join(root, LEGACY_LAYOUT.applicationFolder))) return "legacy";
  return "none";
}
