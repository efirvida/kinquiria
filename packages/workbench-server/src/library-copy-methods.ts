/** Copy a source into another library (#209, ADR-0009). Browser-safe: no Node or harness import (the renderer bundles the protocol). */
import { nonEmpty, object, oneOf, str } from "./schema.js";

export const LIBRARY_COPY_METHODS = {
  /**
   * A copy is a new source in the target, with provenance `copied from <library>:<source>`. Never a
   * link and never a merge. If the target's identity rules match the copy to a source it already
   * holds, `action` says `reused` (or `pending`) and no new source is made. Refusals are errors:
   * `not_found` (no such source or target), `read_only_library`, `rejected` (the same library).
   */
  "library.copy": {
    params: object({
      qualifiedRef: nonEmpty(),
      targetLibraryId: nonEmpty(),
    }),
    result: object(
      {
        action: oneOf(["copied", "reused", "pending"]),
        copiedFrom: nonEmpty(),
        provenance: str(),
        targetLibraryId: nonEmpty(),
      },
      { targetSourceId: nonEmpty(), targetQualifiedRef: nonEmpty() },
    ),
  },
} as const;
