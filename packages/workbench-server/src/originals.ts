/**
 * The files a person keeps as they came (original data): each with the fingerprint it had that day, in one small file of
 * the project. The application does not change, move away or replace them, and on disk they are read-only, so a script
 * that opens one to write is refused by the system. A program can still replace a file: the fingerprint tells.
 */
import { chmod, lstat } from "node:fs/promises";
import { layoutPath } from "@kinquiria/core";
import { createByPath } from "./by-path.js";
import { type MethodError, refusal } from "./errors.js";
import { sha256OfFile } from "./file-io.js";
import type { Methods } from "./methods.js";
import { confineToProject } from "./project-path.js";

export interface Original {
  /** When the person said it. */
  readonly at: string;
  readonly revision: string;
}

/** Why it is not changed, said where a change was asked for. */
export const originalData = (): MethodError =>
  refusal("rejected", "This file is kept as it came, so it is not changed. Work on a copy of it.");

export type Originals = ReturnType<typeof createOriginals>;
export function createOriginals(options: {
  readonly projectDir: string;
  readonly now: () => Date;
  /** Its content is the same, and what can be done with it is not: the views look at it again. */
  readonly changed: (path: string) => void;
}) {
  const { projectDir } = options;
  const { all, write, of, moved } = createByPath<Original>({
    file: () => layoutPath(projectDir, "originals"),
    under: "files",
    written: { version: 1 },
    damaged: () => refusal("rejected", "The list of the files kept as they came cannot be read."),
  });
  /** Read-only for everyone, or writable by its owner again. */
  const writableOnDisk = async (target: string, yes: boolean) => {
    const { mode } = await lstat(target);
    await chmod(target, yes ? mode | 0o200 : mode & ~0o222);
  };

  return {
    of,
    moved,
    async keep({
      path,
      keep,
    }: Methods["files.original"]["params"]): Promise<Methods["files.original"]["result"]> {
      const { target, rel } = confineToProject(projectDir, path, "files");
      const files = all();
      const { [rel]: held, ...rest } = files;
      if (keep) {
        if (!(await lstat(target)).isFile()) throw refusal("rejected", "not a file");
        const revision = await sha256OfFile(target);
        write({ ...rest, [rel]: { at: options.now().toISOString(), revision } });
        await writableOnDisk(target, false);
      } else if (held !== undefined) {
        write(rest);
        await writableOnDisk(target, true);
      }
      options.changed(rel);
      return {};
    },
  };
}
