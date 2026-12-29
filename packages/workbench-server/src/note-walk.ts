import type { Dirent } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join } from "node:path";

const MAX_NOTE_BYTES = 512 * 1024;
const MAX_FILES = 5000;
const MAX_DEPTH = 4;

/** Every Markdown file of a folder of notes with its text, in the order of their names. Hidden ones, and what is too large or too deep, are left out. */
export async function* noteFiles(
  dir: string,
  depth = 0,
  seen = { files: 0 },
): AsyncGenerator<{ file: string; text: string }> {
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith(".")) continue;
    const file = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (depth < MAX_DEPTH) yield* noteFiles(file, depth + 1, seen);
    } else if (entry.isFile() && extname(entry.name).toLowerCase() === ".md") {
      if (++seen.files > MAX_FILES) return;
      if ((await stat(file)).size > MAX_NOTE_BYTES) continue;
      yield { file, text: await readFile(file, "utf8") };
    }
  }
}
