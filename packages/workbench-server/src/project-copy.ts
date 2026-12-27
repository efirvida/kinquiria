/**
 * A copy of the person's files, to run their analyses in without touching anything of theirs. The application's folder and other
 * hidden ones stay behind, and so do the caches a program makes again. On a disk that can, the copy shares its bytes with the
 * project until one of them changes, so gigabytes of data cost nothing.
 */
import { constants, existsSync } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  readlink,
  realpath,
  rm,
  stat,
  statfs,
  symlink,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { layoutRelative } from "@kinquiria/core";
import { refusal } from "./errors.js";
import { skippedName } from "./project-scan.js";

/** What must stay free on the disk once a copy that takes its own room is there. */
const SPARE_BYTES = 512 * 1024 * 1024;

interface Found {
  readonly path: string;
  readonly bytes: number;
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
  const walk = async (folder: string): Promise<void> => {
    for (const entry of await readdir(join(root, folder), { withFileTypes: true })) {
      signal?.throwIfAborted();
      if (skippedName(entry.name)) continue;
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        await mkdir(join(target, path));
        await walk(path);
      } else if (entry.isFile()) files.push({ path, bytes: (await lstat(join(root, path))).size });
      else if (entry.isSymbolicLink()) await copyLink(root, target, path);
    }
  };
  await walk("");
  // An analysis can read a result that was kept: those are in the application's folder, and go too.
  const kept = layoutRelative("keptOutputs");
  if (existsSync(join(root, kept))) {
    await mkdir(join(target, kept), { recursive: true });
    await walk(kept);
  }
  if (files.length === 0) return;

  const shares = await canShare(root, target, files[0] as Found);
  if (!shares) {
    const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
    const disk = await statfs(target);
    if (bytes + SPARE_BYTES > disk.bavail * disk.bsize)
      throw refusal(
        "rejected",
        "The analyses run in a copy of the project, and it does not fit on this disk: it needs {gigabytes} GB free.",
        { gigabytes: Math.ceil((bytes + SPARE_BYTES) / 1e8) / 10 },
      );
  }
  for (const { path } of files) {
    signal?.throwIfAborted();
    await copyFile(join(root, path), join(target, path), constants.COPYFILE_FICLONE);
  }
}

/** Whether the disk can share the bytes of two files: it is asked with one that has some. */
async function canShare(root: string, target: string, file: Found): Promise<boolean> {
  const trial = join(target, file.path);
  try {
    await copyFile(join(root, file.path), trial, constants.COPYFILE_FICLONE_FORCE);
    return true;
  } catch {
    return false;
  }
}

/** A link to something of the project leads to the same thing of the copy; one that leaves the project leads where it did. */
async function copyLink(root: string, target: string, path: string): Promise<void> {
  const to = resolve(root, dirname(path), await readlink(join(root, path)));
  const real = await realpath(to).catch(() => undefined);
  if (real === undefined) return;
  const inside = relative(root, real);
  const mine = inside !== "" && !inside.startsWith("..") && !isAbsolute(inside);
  const kind = (await stat(real)).isDirectory() ? "dir" : "file";
  const place = join(target, path);
  await symlink(mine ? relative(dirname(place), join(target, inside)) : real, place, kind);
}
