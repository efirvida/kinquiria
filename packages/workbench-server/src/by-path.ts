/**
 * What the project says of some of its files, by their path, in one small file of its own: which are kept as they came, what
 * the columns of a table are, where a copy came from.
 */
import { readFileSync } from "node:fs";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { isRecord } from "./common-schemas.js";
import type { MethodError } from "./errors.js";

export function createByPath<T>(options: {
  readonly file: () => string;
  /** The name that they have in it, and what says how it is written. */
  readonly under: string;
  readonly written: Readonly<Record<string, number>>;
  readonly isOne?: (value: unknown) => boolean;
  readonly damaged: () => MethodError;
}) {
  const { file, under } = options;
  function all(): Readonly<Record<string, T>> {
    let text: string;
    try {
      text = readFileSync(file(), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      value = undefined;
    }
    const found = isRecord(value) ? value[under] : undefined;
    // Damaged, it is not read as "nothing was said": what is written over cannot be brought back.
    if (!isRecord(found) || !Object.values(found).every(options.isOne ?? isRecord))
      throw options.damaged();
    return found as Record<string, T>;
  }
  const write = (files: Readonly<Record<string, T>>): void => {
    const sorted = Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1));
    writeWhole(file(), jsonText({ ...options.written, [under]: Object.fromEntries(sorted) }));
  };
  return {
    all,
    write,
    of: (path: string): T | undefined => {
      const files = all();
      return Object.hasOwn(files, path) ? files[path] : undefined;
    },
    /** The file took another name, or its folder did. */
    moved(from: string, to: string): void {
      const files = Object.entries(all());
      const next = files.map(([path, one]): [string, T] => [
        path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path,
        one,
      ]);
      if (next.some(([path], at) => path !== files[at]?.[0])) write(Object.fromEntries(next));
    },
  };
}
