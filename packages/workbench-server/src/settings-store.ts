import { existsSync, lstatSync, readFileSync } from "node:fs";
import { dirname, parse, resolve } from "node:path";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { refusal } from "./errors.js";

/** No symlink component may redirect configuration reads or writes. */
export function configurationPath(path: string): void {
  let current = resolve(path);
  while (current !== parse(current).root) {
    if (existsSync(current) && lstatSync(current).isSymbolicLink())
      throw refusal("rejected", "Configuration paths must not contain symbolic links.");
    current = dirname(current);
  }
}

export function readConfiguration(path: string): unknown {
  configurationPath(path);
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw refusal("rejected", "Configuration file is not valid JSON.");
  }
}

/** For settings and the providers' own data, never for a secret. */
export function writeConfiguration(path: string, value: unknown): void {
  configurationPath(path);
  writeWhole(path, jsonText(value), { mode: 0o600, folderMode: 0o700 });
}
