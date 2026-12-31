/** Names for the files the application makes of what a person reads: a chart, a table. */
import { dashed } from "@kinquiria/core/dashed";
import type { DocumentService } from "./documents.js";
import { MethodError } from "./errors.js";

/** A name of letters, digits and dashes: "Wang and Li 2022, Figure 5" is `wang-and-li-2022-figure-5`. */
export const fileStem = (name: string, otherwise: string): string => dashed(name, otherwise, 60);

/** Whether the project has a file at this path. */
export const isThere = (documents: DocumentService, path: string): Promise<boolean> =>
  documents.read({ path }).then(
    () => true,
    (error: unknown) => {
      if (error instanceof MethodError && error.code === "not_found") return false;
      throw error;
    },
  );
