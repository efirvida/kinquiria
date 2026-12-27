import { existsSync, lstatSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { refusal } from "./errors.js";

/** The application's folder of a project, and its folder of settings where each system keeps them. */
const OWN_FOLDER = /^\.?kinquiria$/;

/**
 * No link may take a read or a write of the settings elsewhere: neither the file, nor its folder, nor any other up to the
 * application's own. What is above is the person's or the system's, and may be a link: `/home` is one in some systems, and
 * `~/.config` for who keeps it somewhere else.
 */
export function configurationPath(path: string): void {
  const places = [resolve(path)];
  for (let at = dirname(resolve(path)); at !== dirname(at); at = dirname(at)) places.push(at);
  const own = places.findIndex((place) => OWN_FOLDER.test(basename(place)));
  for (const place of places.slice(0, Math.max(own, 1) + 1))
    if (lstatSync(place, { throwIfNoEntry: false })?.isSymbolicLink())
      throw refusal("rejected", "Configuration paths must not contain symbolic links.");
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
