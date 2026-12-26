/** How other works cite a reference: their sentences, from Semantic Scholar (ADR-0047, amendment of 2026-12-26). Browser-safe: no Node or harness import. */
import { array, bool, int, nonEmpty, object, oneOf, str } from "./schema.js";

/** What the provider says a citation is for. It never says that a work supports or contradicts another. */
export const CITATION_USE = ["result", "methodology", "background"] as const;

const citing = object(
  {},
  {
    /** The last read that ended well. Without it nobody has read the citations yet. */
    read: object({
      asOf: nonEmpty(),
      /** The citations that were read, with a sentence or without. */
      citations: int(),
      /** There are more citations than were read. */
      cut: bool(),
      /** Those with a sentence: the ones that compare results first, the ones with no label last. */
      works: array(
        object(
          { title: nonEmpty(), sentences: array(str()), uses: array(oneOf(CITATION_USE)) },
          { year: int(), doi: nonEmpty() },
        ),
      ),
    }),
    /** The last read failed; an earlier `read` stays. */
    failed: object({ at: nonEmpty(), reason: oneOf(["busy", "unknown_work", "failed"]) }),
    /** Why it cannot be read now: the reference has no DOI, or this build has no network. */
    blocked: oneOf(["no-doi", "no-grant"]),
  },
);
const params = object({ qualifiedRef: nonEmpty() });

export const CITING_METHODS = {
  /** What was read before, with no network. */
  "library.source.citing": { params, result: citing },
  /** Asks the provider, because a person did. */
  "library.source.citing.read": { params, result: citing },
};
