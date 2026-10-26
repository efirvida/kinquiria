import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, parse, resolve } from "node:path";
import { MethodError } from "./errors.js";

/** No symlink component may redirect configuration reads or writes. */
export function configurationPath(path: string): void {
  let current = resolve(path);
  while (current !== parse(current).root) {
    if (existsSync(current) && lstatSync(current).isSymbolicLink())
      throw new MethodError("rejected", "Configuration paths must not contain symbolic links.");
    current = dirname(current);
  }
}

export function readConfiguration(path: string): unknown {
  configurationPath(path);
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new MethodError("rejected", "Configuration file is not valid JSON.");
  }
}

/** Shared atomic writer for non-secret settings and provider metadata only. */
export function writeConfiguration(path: string, value: unknown): void {
  configurationPath(path);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  renameSync(temporary, path);
}
