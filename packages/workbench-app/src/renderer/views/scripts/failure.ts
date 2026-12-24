// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { cellLine } from "../notebook/cellchrome.ts";
import type { Entry } from "./consoles.ts";

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");
const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The line of the last frame that names this file: `fit.py:4` as IPython writes it, `File "…/fit.py", line 4` as Python does. */
export function fileLine(traceback: readonly string[], path: string): number | undefined {
  const name = literal(path.slice(path.lastIndexOf("/") + 1));
  const frames = new RegExp(`(?:^|[\\s"'/\\\\])${name}(?::(\\d+)|["'], line (\\d+))`, "gm");
  let line: number | undefined;
  for (const found of traceback.join("\n").replace(ANSI, "").matchAll(frames))
    line = Number(found[1] ?? found[2]);
  return line;
}

/**
 * Where an error of an entry points in a script: the line of the lines that ran, or of the file when they called into it or it ran whole.
 * `path` is the script on the screen, for what was typed: it may have called a function of it. Pure.
 */
export function failingLine(
  entry: Pick<Entry, "kind" | "path" | "from">,
  traceback: readonly string[],
  path: string,
): { path: string; line: number } | undefined {
  const file = entry.path ?? path;
  const cell = entry.kind === "lines" ? cellLine(traceback) : undefined;
  const line = cell === undefined ? fileLine(traceback, file) : (entry.from ?? 1) + cell - 1;
  return line === undefined ? undefined : { path: file, line };
}
