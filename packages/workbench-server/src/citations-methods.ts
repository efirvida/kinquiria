/** The Citations mode of Discover: the works that cite the articles of a library (ADR-0047, mockup discover-citations.html). Browser-safe: no Node or harness import. */
import { array, bool, int, nonEmpty, nullable, object, oneOf, type Schema, str } from "./schema.js";

const libraryId = nonEmpty();

/** What a provider did in the last refresh. `not_asked` carries the reason in `detail`. */
const providerStatus = oneOf(["read", "failed", "out_of_budget", "refused", "not_asked"]);
const provider = object(
  { id: nonEmpty(), name: nonEmpty(), status: providerStatus },
  { detail: str(), requests: int(), budget: int(), read: int(), failed: int() },
);

/**
 * Why a refresh cannot run now. `no-grant`: this build cannot reach any provider. `no-key`: OpenAlex refuses
 * keyless requests (a refusal, not an empty list). `no-doi`: no article has a DOI to ask about. `budget`: the last
 * refresh used all its requests.
 */
const blocked = oneOf(["no-grant", "no-key", "no-doi", "budget"]);

/** The Citations snapshot of one library, with the works it found. `work` is the Discover work schema. */
export const citationsResult = <W>(work: Schema<W>) =>
  object(
    {
      libraryId,
      /** When the stored snapshot was read from the providers; null before the first refresh. */
      asOf: nullable(str()),
      /** The snapshot is older than the threshold (or absent): opening the view refreshes it. */
      due: bool(),
      thresholdHours: int(),
      /** Library articles with a DOI that were asked about. */
      asked: int(),
      /** Library articles cited by at least one work in the snapshot. */
      cited: int(),
      /** Library articles without a DOI, which are not asked. */
      withoutDoi: int(),
      /** The last refresh failed: the stored snapshot stays visible and is marked stale. */
      stale: bool(),
      providers: array(provider),
      works: array(work),
      /** Citing works not listed because the per-article cap stopped the walk. */
      capped: int(),
      /** Requests the last refresh sent, and the budget that bounded it. */
      requests: int(),
      budget: int(),
      /** Works of the snapshot outside the years asked for: read, and not listed. */
      outsideYears: int(),
      /** Articles whose DOI the last refresh could not read, each with the reason. */
      failures: array(object({ sourceId: nonEmpty(), doi: nonEmpty(), reason: str() })),
    },
    {
      blocked,
      blockedReason: str(),
      failedAt: str(),
      failedReason: str(),
      yearFrom: int(),
      yearTo: int(),
    },
  );

export const citationsMethods = <W>(work: Schema<W>) => ({
  "discover.citations": {
    params: object({ libraryId }),
    result: citationsResult(work),
  },
  "discover.citations.refresh": {
    /** Without years or a budget the refresh keeps the years last asked for, and its own budget. */
    params: object({ libraryId }, { yearFrom: int(), yearTo: int(), budget: int() }),
    result: citationsResult(work),
  },
});
