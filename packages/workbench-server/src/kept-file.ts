import { readFileSync } from "node:fs";
import type { MethodError } from "./errors.js";
import { errno } from "./file-io.js";

/**
 * What the application keeps of the person in a JSON file of its own. A file that is not there says `empty`; one that is
 * damaged is refused and never read as empty: what is then written over it could not be brought back.
 */
export function readKept<T>(
  file: string,
  empty: T,
  /** What the file says, or nothing when it is not what this version writes. */
  read: (value: unknown) => T | undefined,
  damaged: () => MethodError,
): T {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if (errno(error) === "ENOENT") return empty;
    throw error;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw damaged();
  }
  const kept = read(value);
  if (kept === undefined) throw damaged();
  return kept;
}
