import { constants } from "node:fs";
import { copyFile, cp, lstat, mkdir, realpath, rm, stat } from "node:fs/promises";
import { basename, extname, isAbsolute, join, relative, sep } from "node:path";

/** What became of the files a person gave to a project. */
export interface AddedFiles {
  /** The paths of the copies in the project. */
  readonly added: string[];
  /** The names of what could not be copied: what cannot be read, or a folder that has the project inside. */
  readonly refused: string[];
}

/** What the application and Git keep for themselves: nothing is put there by hand. */
const OWN = /^\.(kinquiria|git)$/i;

/**
 * Copies files and folders the person chose or dropped into a folder of the project (`to`; without it, the project's own),
 * each under its own name or, when that is taken, under a free one (`data-2.csv`). Nothing is written over, and the
 * originals stay where they are. Of a folder, links and what is of Git stay out, as when a folder of the project is copied.
 */
export async function addFiles(
  projectDir: string,
  paths: readonly unknown[],
  to = "",
): Promise<AddedFiles> {
  const added: string[] = [];
  const refused: string[] = [];
  const dir = await folderIn(projectDir, to);
  for (const path of paths) {
    if (typeof path !== "string" || !isAbsolute(path)) continue;
    const name = basename(path);
    try {
      if (dir === undefined) throw new Error("not a folder of the project");
      const what = await stat(path);
      if (!what.isFile() && !what.isDirectory()) throw new Error("not a file or a folder");
      const copied = what.isFile()
        ? await underFreeName(name, extname(name), (free) =>
            copyFile(path, join(dir, free), constants.COPYFILE_EXCL),
          )
        : await copyFolder(path, dir, name);
      added.push(to === "" ? copied : `${to}/${copied}`);
    } catch {
      refused.push(name);
    }
  }
  return { added, refused };
}

/** The folder at a path of the project, or nothing when it is not one the person may put files in. */
async function folderIn(projectDir: string, to: string): Promise<string | undefined> {
  if (to === "") return projectDir;
  const parts = to.split("/");
  if (parts.some((part) => part === "" || part === "." || part === ".." || OWN.test(part))) return;
  const root = await realpath(projectDir);
  const dir = await realpath(join(root, ...parts)).catch(() => undefined);
  // A link inside the project can lead out of it.
  if (dir === undefined || !isInside(root, dir) || !(await stat(dir)).isDirectory()) return;
  return dir;
}

const isInside = (outer: string, path: string): boolean => {
  const way = relative(outer, path);
  return way !== ".." && !way.startsWith(`..${sep}`) && !isAbsolute(way);
};

async function copyFolder(path: string, dir: string, name: string): Promise<string> {
  const from = await realpath(path);
  if (isInside(from, await realpath(dir))) throw new Error("a folder cannot be copied into itself");
  const made = await underFreeName(name, "", (free) => mkdir(join(dir, free)));
  try {
    await cp(from, join(dir, made), {
      recursive: true,
      filter: async (one) => basename(one) !== ".git" && !(await lstat(one)).isSymbolicLink(),
    });
  } catch (error) {
    // Half a folder would look as if it were whole.
    await rm(join(dir, made), { recursive: true, force: true });
    throw error;
  }
  return made;
}

/** Makes it under its name, or under the first that is free. */
async function underFreeName(
  name: string,
  extension: string,
  make: (free: string) => Promise<unknown>,
): Promise<string> {
  const stem = name.slice(0, name.length - extension.length);
  for (let copy = 1; ; copy++) {
    const free = copy === 1 ? name : `${stem}-${copy}${extension}`;
    try {
      await make(free);
      return free;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || copy === 1000) throw error;
    }
  }
}
