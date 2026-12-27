/**
 * The files a person keeps as they came (original data): each with the fingerprint it had that day, in one small file of
 * the project. The application does not change, move away or replace them, and on disk they are read-only, so a script
 * that opens one to write is refused by the system. A program can still replace a file: the fingerprint tells.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { chmod, lstat } from "node:fs/promises";
import { dirname } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { isRecord } from "./common-schemas.js";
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
  const file = () => layoutPath(projectDir, "originals");

  function all(): Record<string, Original> {
    let text: string;
    try {
      text = readFileSync(file(), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
    // Damaged, it is not read as "nothing is protected": what is written over cannot be brought back.
    const value: unknown = JSON.parse(text);
    if (!isRecord(value) || !isRecord(value.files))
      throw refusal("rejected", "The list of the files kept as they came cannot be read.");
    return value.files as Record<string, Original>;
  }
  function write(files: Readonly<Record<string, Original>>): void {
    const target = file();
    mkdirSync(dirname(target), { recursive: true });
    const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
    writeFileSync(`${target}.tmp`, `${JSON.stringify({ version: 1, files: sorted }, null, 2)}\n`);
    renameSync(`${target}.tmp`, target);
  }
  /** Read-only for everyone, or writable by its owner again. */
  const writableOnDisk = async (target: string, yes: boolean) => {
    const { mode } = await lstat(target);
    await chmod(target, yes ? mode | 0o200 : mode & ~0o222);
  };

  return {
    of: (path: string): Original | undefined => all()[path],
    /** The file took another name, or its folder did. */
    moved(from: string, to: string): void {
      const files = Object.entries(all());
      const next = files.map(([path, one]): [string, Original] => [
        path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path,
        one,
      ]);
      if (next.some(([path], at) => path !== files[at]?.[0])) write(Object.fromEntries(next));
    },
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
