/** References as a file for another program (ADR-0112). Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { array, int, nonEmpty, object, oneOf, str } from "./schema.js";

export const LIBRARY_EXPORT_METHODS = {
  /**
   * The references named, in that order, as BibTeX, RIS or CSL-JSON, each with the key a manuscript of this project cites
   * it by; as text (APA), one in each paragraph; or only their keys, as `\\cite` takes them. `file` is in base64. Nothing is written: the person says where it is kept. `not_found` names a reference that no
   * library of the project has.
   */
  "library.export": {
    params: object({
      refs: array(nonEmpty()),
      format: oneOf(["bibtex", "ris", "csl", "text", "keys"]),
    }),
    result: object({ file: str(), count: int() }),
  },
} as const;
