/**
 * The names that files had. What was written down of a file (a run of a script, what made a kept figure) says the name it had
 * that day, and is not written again when the person gives it another one: it is followed to the name it has now.
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { pathAfter } from "./path-after.js";

interface Rename {
  readonly at: string;
  readonly from: string;
  readonly to: string;
}

export function writeRename(projectDir: string, rename: Rename): void {
  const file = layoutPath(projectDir, "renames");
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(rename)}\n`);
}

function renamesOf(projectDir: string): Rename[] {
  let text: string;
  try {
    text = readFileSync(layoutPath(projectDir, "renames"), "utf8");
  } catch {
    return [];
  }
  return text.split("\n").flatMap((line) => {
    try {
      const { at, from, to } = JSON.parse(line) as Partial<Rename>;
      return typeof at === "string" && typeof from === "string" && typeof to === "string"
        ? [{ at, from, to }]
        : [];
    } catch {
      return []; // The last line, empty or cut short by a crash.
    }
  });
}

/** The name that a file has now, from the one that it had at a moment. */
export function namesNow(projectDir: string): (path: string, since: string) => string {
  const renames = renamesOf(projectDir).map((one) => ({ at: one.at, after: pathAfter(one) }));
  return (path, since) =>
    renames.reduce((name, { at, after }) => (at >= since ? after(name) : name), path);
}
