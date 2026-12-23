import type { Methods } from "@kinquiria/workbench-server/protocol";

export type KeptArtifact = Methods["notebook.artifacts"]["result"]["artifacts"][number];
export type Candidate = Methods["notebook.artifacts"]["result"]["candidates"][number];

/** What a cell's outputs need to keep an output as a file: what is kept, what could be, and why not now. */
export interface Keeping {
  readonly kept: readonly KeptArtifact[];
  readonly candidates: readonly Candidate[];
  /** An output is being kept. */
  readonly busy: boolean;
  onKeep(output: number): void;
}

/** How an output stands: it can be kept, it is kept, or it changed since it was. */
export type Kept = "no" | "kept" | "changed";
export function keptState(keeping: Keeping | undefined, output: number): Kept {
  const kept = keeping?.kept.some((item) => item.output === output) === true;
  if (!kept) return "no";
  return keeping?.candidates.some((item) => item.output === output) === true ? "changed" : "kept";
}
