/** Names for the files the application makes of what a person reads: a chart, a table. */
import type { DocumentService } from "./documents.js";
import { MethodError } from "./errors.js";

/** A name of letters, digits and dashes: "Wang and Li 2022, Figure 5" is `wang-and-li-2022-figure-5`. */
export function fileStem(name: string, otherwise: string): string {
  const stem = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return stem === "" ? otherwise : stem;
}

/** Whether the project has a file at this path. */
export const isThere = (documents: DocumentService, path: string): Promise<boolean> =>
  documents.read({ path }).then(
    () => true,
    (error: unknown) => {
      if (error instanceof MethodError && error.code === "not_found") return false;
      throw error;
    },
  );
