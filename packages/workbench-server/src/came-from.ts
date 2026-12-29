/**
 * Where a file of the project came from, when it was copied from another computer (ADR-0108, decision 20): which computer, its
 * path there, and what was run there before it was written.
 */
import { layoutPath } from "@kinquiria/core";
import { createByPath } from "./by-path.js";
import { refusal } from "./errors.js";

export interface CameFrom {
  readonly computer: string;
  /** The folder of the analysis there, and the whole path of the file. */
  readonly folder: string;
  readonly path: string;
  /** When it was last written there, and when it was copied. */
  readonly written: string;
  readonly at: string;
  /** What was copied: with another, it was changed here. */
  readonly revision: string;
  /** What was run in that folder before it was written, and the number of its job. */
  readonly line?: string;
  readonly number?: string;
  readonly modules?: readonly string[];
}

export type AllCameFrom = ReturnType<typeof createCameFrom>;
export function createCameFrom({ projectDir }: { readonly projectDir: string }) {
  const { all, write, of, moved } = createByPath<CameFrom>({
    file: () => layoutPath(projectDir, "cameFrom"),
    under: "files",
    written: { format: 1 },
    damaged: () =>
      refusal("rejected", "The file that says where the copied files came from cannot be read."),
  });
  return {
    of,
    moved,
    record(found: Readonly<Record<string, CameFrom>>): void {
      if (Object.keys(found).length > 0) write({ ...all(), ...found });
    },
    /** The file, or the folder, was deleted: another with its name did not come from there. */
    gone(path: string): void {
      const held = Object.entries(all());
      const left = held.filter(([one]) => one !== path && !one.startsWith(`${path}/`));
      if (left.length < held.length) write(Object.fromEntries(left));
    },
  };
}
