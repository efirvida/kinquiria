import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { DISCOVER_DIRECTORY } from "./discover-store.js";

/**
 * What a provider said on a day, kept in the project: one JSON file for each thing asked about, under
 * `.kinquiria/discover/<folder>/`. A file that is missing or cannot be read is a thing nobody asked about yet.
 */
export function snapshotStore<T>(workspace: string, folder: string) {
  const fileOf = (id: string) =>
    join(
      resolve(workspace),
      DISCOVER_DIRECTORY,
      folder,
      `${createHash("sha256").update(id).digest("hex").slice(0, 24)}.json`,
    );
  return {
    read(id: string): T | undefined {
      try {
        return JSON.parse(readFileSync(fileOf(id), "utf8")) as T;
      } catch {
        return undefined;
      }
    },
    write: (id: string, value: T): void => writeWhole(fileOf(id), jsonText(value)),
  };
}
