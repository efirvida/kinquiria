/**
 * How often each reference was cited, asked again (ADR-0010 decision 2). A count belongs to the database that gave it and to
 * the day it was read: counts of two databases are never added, and no answer is not zero.
 *
 * WHERE IT LIVES: `library/citation-counts/CC-nnnn.json`, one append-only record for the references asked about together.
 * WHAT IT READS AS: `countDescriptors` gives each count the shape of what a database said when the reference came in, so
 * everything that reads citations (the details, the charts, the network) reads the newest one.
 */
import { actProblems, appendRecord, type RecordProblem, type Written } from "./record-commit.js";
import { type DescriptorRecord, LIBRARY_RECORD_VERSION } from "./records.js";

export const CITATION_COUNT_DIRECTORY = "library/citation-counts";

export interface CitationCountRecord {
  readonly recordVersion: 1;
  readonly id: string;
  /** `openalex`: the id its descriptors use. */
  readonly provider: string;
  readonly actor: { readonly id: string };
  readonly ts: string;
  readonly counts: readonly { readonly sourceId: string; readonly citations: number }[];
}

export function validateCitationCountRecord(value: unknown): readonly RecordProblem[] {
  const problems = actProblems(value);
  const { provider, counts } = (value ?? {}) as Partial<CitationCountRecord>;
  if (typeof provider !== "string" || provider === "")
    problems.push({ path: "provider", message: "must be a non-empty string" });
  if (!Array.isArray(counts) || counts.length === 0)
    problems.push({ path: "counts", message: "must say something about at least one source" });
  else
    counts.forEach((count: Partial<CitationCountRecord["counts"][number]>, index) => {
      if (typeof count?.sourceId !== "string" || count.sourceId === "")
        problems.push({ path: `counts[${index}].sourceId`, message: "must name a source" });
      if (!Number.isInteger(count?.citations) || (count?.citations ?? -1) < 0)
        problems.push({
          path: `counts[${index}].citations`,
          message: "must be a non-negative integer",
        });
    });
  return problems;
}

/** Each count as something a database said about its reference on that day. */
export const countDescriptors = (records: readonly CitationCountRecord[]): DescriptorRecord[] =>
  records.flatMap(({ id, provider, ts, counts }) =>
    counts.map(({ sourceId, citations }) => ({
      recordVersion: LIBRARY_RECORD_VERSION,
      id: `${id}-${sourceId}`,
      sourceId,
      provider,
      importId: id,
      asOf: ts,
      fields: { citations },
      provenance: { importId: id, origin: provider },
    })),
  );

export function recordCitationCounts(
  root: string,
  draft: Pick<CitationCountRecord, "provider" | "actor" | "ts" | "counts">,
): Promise<Written> {
  return appendRecord<CitationCountRecord>(root, {
    directory: CITATION_COUNT_DIRECTORY,
    prefix: "CC",
    record: (id) => ({ recordVersion: 1, id, ...draft }),
    validate: validateCitationCountRecord,
    sourceIds: ({ counts }) => counts.map(({ sourceId }) => sourceId),
    instrument: "library.citation-count.v1",
    capabilityVersion: "library.adr0010",
    note: ({ id, counts, provider }) =>
      `citation counts of ${counts.length} references read from ${provider} (${id})`,
  });
}
