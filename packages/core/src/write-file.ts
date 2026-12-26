/**
 * Writing a file whole: whoever reads finds what there was or what there is now, never half of it, and a write that fails
 * leaves nothing behind. The new text goes to a file of its own beside the old one and then takes its name.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

export interface WriteWholeOptions {
  /** The permissions of a file that is new. One that exists keeps its own. */
  readonly mode?: number;
  /** The permissions of the folders made for it. */
  readonly folderMode?: number;
}

const PERMISSIONS = 0o777;
// The dot keeps it out of the listings of the folder while it is written.
const besideOf = (file: string) => join(dirname(file), `.${basename(file)}.${randomUUID()}.tmp`);
const modeFor = (mode: number | undefined) => (mode === undefined ? {} : { mode });

export function writeWhole(
  file: string,
  content: string | Uint8Array,
  options: WriteWholeOptions = {},
): void {
  mkdirSync(dirname(file), { recursive: true, ...modeFor(options.folderMode) });
  const existing = statSync(file, { throwIfNoEntry: false });
  const temporary = besideOf(file);
  try {
    writeFileSync(temporary, content, {
      flag: "wx",
      ...modeFor(existing === undefined ? options.mode : existing.mode & PERMISSIONS),
    });
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

/** As `writeWhole`, for who writes something large or many at once. */
export async function writeWholeAsync(
  file: string,
  content: string | Uint8Array,
  options: WriteWholeOptions = {},
): Promise<void> {
  await mkdir(dirname(file), { recursive: true, ...modeFor(options.folderMode) });
  const existing = await stat(file).catch(() => undefined);
  const temporary = besideOf(file);
  try {
    await writeFile(temporary, content, {
      flag: "wx",
      ...modeFor(existing === undefined ? options.mode : existing.mode & PERMISSIONS),
    });
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/** A record as the application keeps it: JSON that a person can read, with a line break at its end. */
export const jsonText = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
