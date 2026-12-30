/**
 * A copy of the person's files, to run their analyses in without touching anything of theirs. The application's folder and other
 * hidden ones stay behind, and so do the caches a program makes again. On a disk that can, the copy shares its bytes with the
 * project until one of them changes, so gigabytes of data cost nothing.
 */
import { constants, existsSync } from "node:fs";
import { copyFile, mkdir, readdir, realpath, rm, stat, statfs, symlink } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import { layoutRelative } from "@kinquiria/core";
import { refusal } from "./errors.js";
import { skippedName } from "./project-scan.js";

/** What must stay free on the disk once a copy that takes its own room is there. */
const SPARE_BYTES = 512 * 1024 * 1024;

interface Found {
  readonly path: string;
  /** Where it is: somewhere else when a link leads out of the project. */
  readonly from: string;
  readonly bytes: number;
  readonly disk: number;
}

/** Copies the project into `target`, which is made again from nothing. `signal` ends it halfway. */
export async function copyProject(
  projectDir: string,
  target: string,
  signal?: AbortSignal,
): Promise<void> {
  const root = await realpath(projectDir);
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  const files: Found[] = [];
  const add = async (from: string, path: string): Promise<void> => {
    const { size, dev } = await stat(from);
    files.push({ path, from, bytes: size, disk: dev });
  };
  /**
   * A link to something of the project leads to the same thing of the copy. What is out of the project is copied too: a run
   * that writes there would write on what is the person's.
   */
  const follow = async (link: string, path: string, within: readonly string[]): Promise<void> => {
    const real = await realpath(link).catch(() => undefined);
    if (real === undefined) return;
    const kind = await stat(real);
    if (isIn(root, real)) {
      const place = join(target, path);
      const to = join(target, relative(root, real));
      await symlink(relative(dirname(place), to), place, kind.isDirectory() ? "dir" : "file");
    } else if (kind.isFile()) await add(real, path);
    else if (kind.isDirectory()) {
      if (isIn(real, root) || real === root)
        throw refusal(
          "rejected",
          "The analyses run in a copy of the project, and {path} is a link to a folder that has the project inside.",
          { path },
        );
      // A folder that has a link to itself has no end.
      if (within.includes(real)) return;
      await mkdir(join(target, path));
      await walk(real, path, [...within, real]);
    }
  };
  const walk = async (folder: string, at: string, within: readonly string[]): Promise<void> => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      signal?.throwIfAborted();
      if (skippedName(entry.name)) continue;
      const from = join(folder, entry.name);
      const path = join(at, entry.name);
      if (entry.isDirectory()) {
        await mkdir(join(target, path));
        await walk(from, path, within);
      } else if (entry.isFile()) await add(from, path);
      else if (entry.isSymbolicLink()) await follow(from, path, within);
    }
  };
  await walk(root, "", []);
  // An analysis can read a result that was kept: those are in the application's folder, and go too.
  const kept = layoutRelative("keptOutputs");
  if (existsSync(join(root, kept))) {
    await mkdir(join(target, kept), { recursive: true });
    await walk(join(root, kept), kept, []);
  }
  if (files.length === 0) return;

  // Each disk that something comes from is asked with one of its files.
  const shares = new Map<number, boolean>();
  for (const file of files)
    if (!shares.has(file.disk)) shares.set(file.disk, await canShare(target, file));
  const bytes = files.reduce((sum, file) => sum + (shares.get(file.disk) ? 0 : file.bytes), 0);
  if (bytes > 0) {
    const disk = await statfs(target);
    if (bytes + SPARE_BYTES > disk.bavail * disk.bsize)
      throw refusal(
        "rejected",
        "The analyses run in a copy of the project, and it does not fit on this disk: it needs {gigabytes} GB free.",
        { gigabytes: Math.ceil((bytes + SPARE_BYTES) / 1e8) / 10 },
      );
  }
  for (const { path, from } of files) {
    signal?.throwIfAborted();
    await copyFile(from, join(target, path), constants.COPYFILE_FICLONE);
  }
}

/** Whether the disk can share the bytes of two files: it is asked with one that has some. */
async function canShare(target: string, file: Found): Promise<boolean> {
  try {
    await copyFile(file.from, join(target, file.path), constants.COPYFILE_FICLONE_FORCE);
    return true;
  } catch {
    return false;
  }
}

const isIn = (folder: string, path: string): boolean => {
  const inside = relative(folder, path);
  return inside !== "" && !inside.startsWith("..") && !isAbsolute(inside);
};
