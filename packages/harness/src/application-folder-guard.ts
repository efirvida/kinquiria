/**
 * The agent's file tools do not reach the application's hidden folder (ADR-0067 d.7). Those tools are Pi's own
 * (`read`, `write`, `edit`, `grep`, `find`, `ls`), so the one place to say it is the extension hooks around them:
 * a call that names the folder is refused before it runs, and a search or listing of the whole project drops what
 * it found there. Notes, the library and the ledger are reached through their own tools. Pure given the file
 * system: the path is resolved the way the tool will (relative to the session's folder, `~`, a leading `@`, and
 * every symlink on the way) before it is compared.
 */

import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isInsideApplicationFolder, isKeptFile, layoutRelative } from "@kinquiria/core";
import { slashed } from "@kinquiria/core/slashes";

export const APPLICATION_FOLDER_REFUSAL =
  "This folder belongs to the application and is not edited as a file. Notes, the library and the ledger have their own tools.";

/** The tools whose `path` is a file or folder to act on. */
export const PATH_TOOLS: ReadonlySet<string> = new Set([
  "read",
  "write",
  "edit",
  "grep",
  "find",
  "ls",
]);
/** The tools that look through a folder: asked about the whole project they must not report the hidden folder. */
const SEARCH_TOOLS = new Set(["grep", "find", "ls"]);

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/** The path as the tool will open it. */
function asOpened(cwd: string, path: string): string {
  const spaced = path.replace(UNICODE_SPACES, " ");
  const bare = spaced.startsWith("@") ? spaced.slice(1) : spaced;
  if (/^file:\/\//.test(bare)) return fileURLToPath(bare);
  const home =
    bare === "~" ? homedir() : bare.startsWith("~/") ? join(homedir(), bare.slice(2)) : bare;
  return resolve(cwd, home);
}

/** The real location of a path that may not exist yet: its deepest existing part resolved, the rest kept. */
function realLocation(path: string): string {
  let existing = path;
  const rest: string[] = [];
  while (!existsSync(existing) && dirname(existing) !== existing) {
    rest.unshift(existing.slice(dirname(existing).length + 1));
    existing = dirname(existing);
  }
  return join(realpathSync(existing), ...rest);
}

/** Whether a path, as the agent wrote it, is the project's hidden folder or inside it, by name or by symlink. */
export function namesApplicationFolder(cwd: string, path: string): boolean {
  const opened = asOpened(cwd, path);
  const root = realpathSync(cwd);
  const lexical = relative(resolve(cwd), opened);
  const real = relative(root, realLocation(opened));
  return [lexical, real].some((rel) => !isAbsolute(rel) && isInsideApplicationFolder(rel));
}

/** Whether a path, as the agent wrote it, is a kept file, by name and once every symlink is followed. */
function opensKeptFile(cwd: string, path: string): boolean {
  const opened = asOpened(cwd, path);
  return [relative(resolve(cwd), opened), relative(realpathSync(cwd), realLocation(opened))].every(
    (rel) => isKeptFile(slashed(rel)),
  );
}

/** Whether a path, as the agent wrote it, is the folder `cwd` or inside it, by name and once every symlink is followed. */
export function isInsideFolder(cwd: string, path: string): boolean {
  const opened = asOpened(cwd, path);
  return [relative(resolve(cwd), opened), relative(realpathSync(cwd), realLocation(opened))].every(
    (rel) => rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel),
  );
}

/** Whether a path, as the agent wrote it, is a file with this ending, by name or once every symlink is followed. */
export function opensFileEnding(cwd: string, path: string, ending: string): boolean {
  const opened = asOpened(cwd, path);
  return [opened, realLocation(opened)].some((file) => file.toLowerCase().endsWith(ending));
}

/** Whether a path is the project folder itself: a search from there would walk into the hidden folder. */
function isProjectRoot(cwd: string, path: string | undefined): boolean {
  return path === undefined || realLocation(asOpened(cwd, path)) === realpathSync(cwd);
}

const stringOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

/** `tool_call`: refuse a file tool aimed at the application's folder. */
export function guardApplicationFolderCall(
  cwd: string,
  toolName: string,
  input: Record<string, unknown>,
): { block: true; reason: string } | undefined {
  if (!PATH_TOOLS.has(toolName)) return undefined;
  const path = stringOf(input.path);
  if (path === undefined) return undefined;
  // A kept figure or table is read as the file it is, and changed by nobody.
  if (toolName === "read" && opensKeptFile(cwd, path)) return undefined;
  return namesApplicationFolder(cwd, path)
    ? { block: true, reason: APPLICATION_FOLDER_REFUSAL }
    : undefined;
}

const hiddenLine = () =>
  new RegExp(
    `^(\\./)?${layoutRelative("applicationFolder").replace(/\./g, "\\.")}(/|:\\d+:|-\\d+-|$)`,
    "i",
  );

/**
 * `tool_result`: a search or listing of the whole project reports lines that start with the path of what they
 * found, relative to the project (`grep`: `path:line: text` and `path-line- text`; `find`: the path; `ls`: the name).
 * The ones in the application's folder are dropped. `undefined` when nothing changes.
 */
export function filterApplicationFolderResult(
  cwd: string,
  toolName: string,
  input: Record<string, unknown>,
  content: readonly { type: string; text?: string }[],
): { type: "text"; text: string }[] | undefined {
  if (!SEARCH_TOOLS.has(toolName) || !isProjectRoot(cwd, stringOf(input.path))) return undefined;
  const hidden = hiddenLine();
  let changed = false;
  const kept = content.map((part) => {
    if (part.type !== "text" || part.text === undefined)
      return part as { type: "text"; text: string };
    const lines = part.text.split("\n");
    const remaining = lines.filter((line) => !hidden.test(line));
    if (remaining.length === lines.length) return { type: "text" as const, text: part.text };
    changed = true;
    return { type: "text" as const, text: remaining.join("\n") };
  });
  return changed ? kept : undefined;
}
