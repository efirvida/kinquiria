/**
 * A DOI found by the title of a reference that has none (ADR-0010: a title match only proposes). It waits for the person
 * and is never written by itself; what they accept becomes their edit, and what they reject is not proposed again.
 *
 * WHERE IT LIVES: `library/doi-matches/DM-nnnn.json`, one append-only record per proposal and per answer.
 */
import { actProblems, appendRecord, type RecordProblem, type Written } from "./record-commit.js";

export const DOI_MATCH_DIRECTORY = "library/doi-matches";
export const DOI_MATCH_STATES = ["proposed", "accepted", "rejected"] as const;

/** The work a database holds under that title. */
export interface DoiMatchWork {
  readonly title: string;
  readonly authors?: readonly string[];
  readonly year?: string;
  readonly venue?: string;
}

export interface DoiMatchRecord {
  readonly recordVersion: 1;
  readonly id: string;
  readonly sourceId: string;
  readonly state: (typeof DOI_MATCH_STATES)[number];
  readonly doi: string;
  /** `crossref`: who holds the work. */
  readonly provider: string;
  /** Present in a proposal. */
  readonly work?: DoiMatchWork;
  readonly actor: { readonly id: string };
  readonly ts: string;
}

export function validateDoiMatchRecord(value: unknown): readonly RecordProblem[] {
  const problems = actProblems(value);
  const record = (value ?? {}) as Partial<DoiMatchRecord>;
  for (const key of ["sourceId", "doi", "provider"] as const)
    if (typeof record[key] !== "string" || record[key] === "")
      problems.push({ path: key, message: "must be a non-empty string" });
  if (!(DOI_MATCH_STATES as readonly unknown[]).includes(record.state))
    problems.push({ path: "state", message: "must be proposed, accepted or rejected" });
  if (record.state === "proposed" && (record.work?.title ?? "") === "")
    problems.push({ path: "work.title", message: "a proposal names the work" });
  return problems;
}

type Proposal = DoiMatchRecord & { readonly work: DoiMatchWork };

/** The proposal that waits for each reference with no DOI. A reference that has one since is not asked about. */
export function pendingDoiMatches(state: {
  readonly doiMatches: readonly DoiMatchRecord[];
  readonly sources: readonly {
    readonly id: string;
    readonly externalIds: readonly { readonly scheme: string }[];
  }[];
}): ReadonlyMap<string, Proposal> {
  const lacking = new Set(
    state.sources
      .filter(({ externalIds }) => !externalIds.some(({ scheme }) => scheme === "doi"))
      .map(({ id }) => id),
  );
  const waiting = new Map<string, Proposal>();
  for (const record of state.doiMatches) {
    if (record.state !== "proposed") waiting.delete(record.sourceId);
    else if (record.work !== undefined && lacking.has(record.sourceId))
      waiting.set(record.sourceId, record as Proposal);
  }
  return waiting;
}

/** The DOIs a person said are not this reference. */
export const rejectedDois = (
  records: readonly DoiMatchRecord[],
  sourceId: string,
): ReadonlySet<string> =>
  new Set(
    records
      .filter((record) => record.sourceId === sourceId && record.state === "rejected")
      .map(({ doi }) => doi),
  );

export function recordDoiMatch(
  root: string,
  draft: Omit<DoiMatchRecord, "recordVersion" | "id">,
): Promise<Written> {
  return appendRecord<DoiMatchRecord>(root, {
    directory: DOI_MATCH_DIRECTORY,
    prefix: "DM",
    record: (id) => ({ recordVersion: 1, id, ...draft }),
    validate: validateDoiMatchRecord,
    sourceIds: ({ sourceId }) => [sourceId],
    instrument: "library.doi-match.v1",
    capabilityVersion: "library.adr0010",
    note: ({ id, sourceId, state, doi }) =>
      `DOI ${doi} ${state} for ${sourceId} by its title (${id})`,
  });
}
