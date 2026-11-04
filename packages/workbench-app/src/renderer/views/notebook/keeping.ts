import type { Methods } from "@kinquiria/workbench-server/protocol";

export type KeptArtifact = Methods["notebook.artifacts"]["result"]["artifacts"][number];
export type Candidate = Methods["notebook.artifacts"]["result"]["candidates"][number];

/** What a cell's outputs need to keep an output as a file: what is kept, what could be, and why not now. */
export interface Keeping {
  readonly kept: readonly KeptArtifact[];
  readonly candidates: readonly Candidate[];
  /** Why nothing can be kept now, in words; nothing when it can. */
  readonly blocked: string | undefined;
  /** An output is being kept. */
  readonly keeping: number | undefined;
  /** The output just kept and its file, for the mockup's "Kept … as an artifact." line. */
  readonly justKept: { readonly output: number; readonly file: string } | undefined;
  onKeep(output: number): void;
}

/** A file's size as the mockup writes it: `412 B`, `3.1 KiB`, `2.4 MiB`. */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

/** What kind of file an output becomes, in the mockup's capitals. */
export const fileKind = (item: { mime: string; kind: string }): string =>
  item.mime === "image/png"
    ? "PNG"
    : item.mime === "image/svg+xml"
      ? "SVG"
      : item.mime === "text/csv"
        ? "CSV"
        : "TXT";

/** The first 8 characters of a content hash, as the mockup shows it. */
export const shortHash = (hash: string): string => hash.replace(/^sha256:/, "").slice(0, 8);
