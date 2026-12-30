/**
 * What the person lets the agents of other programs do in each project (ADR-0083). It is of this computer and not of the project:
 * a project that travels does not bring a door that somebody else opened.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { writeConfiguration } from "./settings-store.js";

/** Each one can do what the ones before it can. */
export const OUTSIDE_DOES = ["reads", "suggests", "works"] as const;
export type OutsideDoes = (typeof OUTSIDE_DOES)[number];
export interface OutsideAccess {
  readonly does: OutsideDoes;
  /** The libraries that are not shown to it. */
  readonly without: readonly string[];
  /** The last program that used it. */
  readonly last?: { readonly name: string; readonly at: string };
}

const folderOf = (projectDir: string): string =>
  existsSync(projectDir) ? realpathSync(projectDir) : projectDir;
/** The files that a project has among those of the application, whatever its folder is called. */
export const projectKey = (projectDir: string): string =>
  createHash("sha256").update(folderOf(projectDir)).digest("hex").slice(0, 24);

export function createOutsideAccess(options: {
  readonly configDir: string;
  readonly projectDir: string;
}) {
  const file = join(options.configDir, "outside", `${projectKey(options.projectDir)}.json`);
  return {
    /** Nothing: the person has not opened the project to any. What cannot be read does not open it either. */
    get(): OutsideAccess | undefined {
      try {
        const saved = JSON.parse(readFileSync(file, "utf8")) as Partial<OutsideAccess>;
        if (saved.does === undefined || !OUTSIDE_DOES.includes(saved.does)) return undefined;
        const { does, without, last } = saved;
        return {
          does,
          without: (Array.isArray(without) ? without : []).filter((id) => typeof id === "string"),
          ...(typeof last?.name === "string" && typeof last.at === "string" ? { last } : {}),
        };
      } catch {
        return undefined;
      }
    },
    set(access: OutsideAccess | undefined): void {
      writeConfiguration(file, { folder: folderOf(options.projectDir), ...access });
    },
  };
}
