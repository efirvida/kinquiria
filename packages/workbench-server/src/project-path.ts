/**
 * The one confinement of a path to the project. Every service that takes a path from a client asks here, and
 * only here, where that path is on disk. Before this module the check was written in seven services, and the
 * copies differed. What each of them checked:
 *
 * | Service    | NUL byte      | Outside the project (`..`, absolute)                 | Library roots (outside the project)   | Symlink on the path | Application's folder            | Other hidden folders       | Path through a file (`ENOTDIR`) |
 * |------------|---------------|------------------------------------------------------|---------------------------------------|---------------------|---------------------------------|----------------------------|---------------------------------|
 * | files      | InvalidParams | harness: `rejected`, "…inside caller workspace"      | admitted                              | harness: `rejected` | `application_folder`            | allowed (listing hides)    | `not_found` (its `present`)     |
 * | documents  | InvalidParams | harness: `rejected`, "…inside caller workspace"      | `rejected`, "…inside the project"     | harness: `rejected` | `application_folder`            | allowed                    | `not_found`                     |
 * | hdf5       | InvalidParams | harness: `rejected`, "…inside caller workspace"      | admitted                              | harness: `rejected` | `application_folder`            | allowed                    | system error (not a refusal)    |
 * | manuscript | InvalidParams | harness: `rejected`, "…inside caller workspace"      | admitted                              | harness: `rejected` | not checked                     | allowed                    | system error (not a refusal)    |
 * | map        | InvalidParams | harness: `rejected`, "…inside caller workspace"      | admitted                              | harness: `rejected` | not checked                     | allowed                    | system error (not a refusal)    |
 * | notebook   | InvalidParams | `rejected`, "path must remain inside the project"    | `rejected`, "…inside the project"     | harness: `rejected` | `rejected`, "…a hidden folder"  | `rejected`, "…hidden folder" | system error (not a refusal)  |
 * | notes      | not checked   | harness, then `rejected`, "not a note"               | `rejected`, "not a note"              | harness: `rejected` | required (notes live in it)     | n/a                        | system error (not a refusal)    |
 *
 * None of them refused an empty path: it named the project folder itself.
 *
 * What the one function checks, for every caller, in this order:
 *
 * 1. The path is not empty and holds no NUL byte (`InvalidParams`).
 * 2. As written (`resolve`, before the file system is looked at) it is inside the project, and not in a library
 *    root outside it, which the harness's `workspacePath` admits for the agent's tools: `rejected`, "path must
 *    remain inside the project".
 * 3. By the path as written still: for the reach `files` it is not in the application's hidden folder
 *    (`application_folder`, ADR-0067 d.7), so a path through a file in that folder is refused too; for the reach
 *    `visible` no part of it is a hidden or skipped folder (`skippedPath`, which the application's folder is):
 *    `rejected`, "path is in a hidden folder".
 * 4. No part of it that exists is a symbolic link, wherever the link points (the harness's `workspacePath`):
 *    `rejected`, in the harness's words. A part that is a file where a folder should be is `not_found`.
 *
 * A backslash is a separator only where the system says so (`node:path`): on POSIX `..\\x` is a file name inside the
 * project, on Windows it climbs and is refused by 2. What kind of file the path must be (`.tex`, `.ipynb`, a note)
 * stays with each caller.
 */

import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { isKeptFile } from "@kinquiria/core";
import { slashed } from "@kinquiria/core/slashes";
import { workspacePath } from "@kinquiria/harness";
import { refuseApplicationFolder } from "./application-folder.js";
import { domain, InvalidParams, refusal } from "./errors.js";
import { errno } from "./file-io.js";
import { skippedPath } from "./project-scan.js";

/**
 * How far into the project a caller's paths may go.
 * - `files`: the person's files, hidden ones too, and never the application's folder.
 * - `read`: the same and the kept figures and tables, which are looked at as files and never changed as files.
 * - `visible`: only what the lists of the person's work show: no hidden or skipped folder anywhere on the path.
 * - `application`: the application's folder too, for the services that keep their own files in it (the notes).
 */
export type Reach = "files" | "read" | "visible" | "application";

export interface ProjectPath {
  /** The project folder, real. */
  readonly root: string;
  /** The absolute path, inside `root`, with no symbolic link among the parts that exist. */
  readonly target: string;
  /** `target` as the project names it: relative, with `/`. Empty for the project folder itself. */
  readonly rel: string;
}

const outside = (rel: string) => rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);

/** Where `path` is inside the project, or a refusal: see the table above. Resolved per call, the root too. */
export function confineToProject(projectDir: string, path: string, reach: Reach): ProjectPath {
  if (path === "") throw new InvalidParams("path must not be empty");
  if (path.includes("\0")) throw new InvalidParams("path must not contain a NUL byte");
  const root = realpathSync(projectDir);
  const lexical = relative(root, resolve(root, path));
  if (outside(lexical)) throw refusal("rejected", "path must remain inside the project");
  if (reach === "files" || (reach === "read" && !isKeptFile(slashed(lexical))))
    refuseApplicationFolder(lexical);
  if (reach === "visible" && skippedPath(lexical))
    throw refusal("rejected", "path is in a hidden folder");
  let target: string;
  try {
    target = domain(() => workspacePath(projectDir, path));
  } catch (error) {
    // Something on the way is a file, not a folder: there is nothing there.
    if (errno(error) === "ENOTDIR") throw refusal("not_found", "not found");
    throw error;
  }
  const rel = relative(root, target);
  // The harness resolves as this function does; asked again so that a change of it cannot widen what is admitted.
  if (outside(rel)) throw refusal("rejected", "path must remain inside the project");
  return { root, target, rel: slashed(rel) };
}
