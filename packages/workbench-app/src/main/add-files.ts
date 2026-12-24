import { constants } from "node:fs";
import { copyFile, stat } from "node:fs/promises";
import { basename, extname, isAbsolute, join } from "node:path";

/** What became of the files a person gave to a project. */
export interface AddedFiles {
  /** The names the copies have in the project folder. */
  readonly added: string[];
  /** The names of what could not be copied: a folder, or a file that cannot be read. */
  readonly refused: string[];
}

/**
 * Copies files the person chose or dropped into the project folder, each under its own name or, when that is taken, under
 * a free one (`data-2.csv`). Nothing is written over, and the originals stay where they are.
 */
export async function addFiles(projectDir: string, paths: readonly unknown[]): Promise<AddedFiles> {
  const added: string[] = [];
  const refused: string[] = [];
  for (const path of paths) {
    if (typeof path !== "string" || !isAbsolute(path)) continue;
    const name = basename(path);
    try {
      if (!(await stat(path)).isFile()) throw new Error("not a file");
      added.push(await copyBeside(path, projectDir, name));
    } catch {
      refused.push(name);
    }
  }
  return { added, refused };
}

async function copyBeside(from: string, dir: string, name: string): Promise<string> {
  const extension = extname(name);
  const stem = name.slice(0, name.length - extension.length);
  for (let copy = 1; ; copy++) {
    const free = copy === 1 ? name : `${stem}-${copy}${extension}`;
    try {
      await copyFile(from, join(dir, free), constants.COPYFILE_EXCL);
      return free;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || copy === 1000) throw error;
    }
  }
}
