/**
 * What the databases filled in for a reference, and when (ADR-0010 decision 2, amendment 2026-12-10).
 *
 * WHERE IT LIVES: `library/enrichments/EN-nnnn.json`, one append-only record per attempt, committed
 * through the ledger like a person's edit (ADR-0057). A record names the database that answered, the
 * date, and the fields it filled (`changes`, each from `null`); an attempt that failed is a record too,
 * with the reason, and fills nothing. The records an import produced are never touched.
 *
 * HOW IT IS READ: `foldEnrichments` lays the filled fields UNDER a person's edits: the person's
 * assertion is folded afterwards, so it is on top whatever the dates say. An entry with no successful
 * record is "not enriched": a missing abstract or DOI on it is unknown, not absent.
 *
 * Who wrote it is filled the same way: the ORCID and the affiliations a database states for an author (`people`), when the
 * entry names that author at that place and says neither (ADR-0011 decision 6). A name that differs is another person here.
 *
 * WHAT IT NEVER DOES: fill a field the entry already states, or one a person edited or cleared.
 * Running it again changes nothing already recorded.
 */
import { Counters, idsOnDisk } from "./admission.js";
import { type CatalogState, loadCatalogState } from "./catalog.js";
import { grouped } from "./grouped.js";
import { normalizeIdentifier, personNameKey } from "./normalize.js";
import { commitRecordFile, inTurn } from "./record-commit.js";
import type { Affiliation, AuthorRecord, AuthorshipRecord } from "./records.js";
import {
  editsInForce,
  type FieldAssertion,
  foldSourceEdits,
  orderedSourceEdits,
  SOURCE_EDIT_FIELDS,
  type SourceEditChange,
  type SourceEditField,
  type SourceEditRecord,
  type SourceEditValue,
  sourceFieldsInForce,
} from "./source-edits.js";

export const ENRICHMENT_DIRECTORY = "library/enrichments";

export const ENRICHMENT_OUTCOMES = ["answered", "not_found", "failed"] as const;

/** What one database said when asked (ADR-0010 decision 3): it answered, did not know, or could not be reached. */
export interface EnrichmentCoverage {
  readonly provider: string;
  readonly outcome: (typeof ENRICHMENT_OUTCOMES)[number];
  readonly detail?: string;
}

/** What a database states of one author of a work. */
export interface EnrichedPerson {
  /** The place among the authors, from 1. */
  readonly position: number;
  readonly name: string;
  /** Normal, and its check digit is right. */
  readonly orcid?: string;
  /** The number OpenAlex gives the author. */
  readonly openalex?: string;
  readonly affiliations?: readonly Affiliation[];
}

/** One attempt to enrich one reference. Never rewritten; a later attempt is a later record. */
export interface EnrichmentRecord {
  readonly recordVersion: 1;
  readonly id: string;
  readonly sourceId: string;
  readonly actor: { readonly id: string };
  readonly ts: string;
  readonly status: "enriched" | "failed";
  /** The database whose answer filled the fields; absent when the attempt failed. */
  readonly provider?: string;
  /** The fields it filled. Empty when the entry already stated everything the answer held. */
  readonly changes: readonly SourceEditChange[];
  /** What it said of the authors that the entry did not. Absent when it filled nothing of them. */
  readonly people?: readonly EnrichedPerson[];
  readonly coverage: readonly EnrichmentCoverage[];
  /** Why the attempt failed, in words. */
  readonly reason?: string;
}

export function validateEnrichmentRecord(
  value: unknown,
): readonly { path: string; message: string }[] {
  const problems: { path: string; message: string }[] = [];
  const record = value as Partial<EnrichmentRecord> | null;
  if (typeof record !== "object" || record === null)
    return [{ path: "", message: "must be an object" }];
  if (record.recordVersion !== 1) problems.push({ path: "recordVersion", message: "must be 1" });
  for (const key of ["id", "sourceId", "ts"] as const)
    if (typeof record[key] !== "string" || record[key] === "")
      problems.push({ path: key, message: "must be a non-empty string" });
  if (typeof record.actor?.id !== "string" || record.actor.id === "")
    problems.push({ path: "actor.id", message: "must be a non-empty string" });
  if (record.status !== "enriched" && record.status !== "failed")
    problems.push({ path: "status", message: "must be enriched or failed" });
  if (record.status === "enriched" && (record.provider ?? "") === "")
    problems.push({ path: "provider", message: "an enrichment names its database" });
  if (record.status === "failed" && (record.reason ?? "") === "")
    problems.push({ path: "reason", message: "a failed attempt says why" });
  if (!Array.isArray(record.changes)) problems.push({ path: "changes", message: "must be a list" });
  else
    record.changes.forEach((change, index) => {
      if (!(SOURCE_EDIT_FIELDS as readonly string[]).includes(change?.field))
        problems.push({ path: `changes[${index}].field`, message: "unknown field" });
    });
  if (record.people !== undefined && !Array.isArray(record.people))
    problems.push({ path: "people", message: "must be a list" });
  else
    record.people?.forEach((person, index) => {
      const at = `people[${index}]`;
      if (!Number.isInteger(person?.position) || typeof person?.name !== "string")
        problems.push({ path: at, message: "must have a place and a name" });
      else if (
        person.orcid !== undefined &&
        normalizeIdentifier("orcid", person.orcid)?.value !== person.orcid
      )
        problems.push({ path: `${at}.orcid`, message: "is not an ORCID" });
      else if (person.openalex !== undefined && !/^A\d+$/.test(person.openalex))
        problems.push({ path: `${at}.openalex`, message: "is not an author of OpenAlex" });
      else if (
        !(person.affiliations ?? []).every(
          (one: Partial<Affiliation> | null) => typeof one?.text === "string" && one.text !== "",
        )
      )
        problems.push({ path: `${at}.affiliations`, message: "must have a name each" });
    });
  if (!Array.isArray(record.coverage))
    problems.push({ path: "coverage", message: "must be a list" });
  return problems;
}

/** What an entry says about its enrichment: the one thing the Library shows. */
export type EnrichmentState =
  | {
      readonly status: "not_enriched";
      /** Why the latest attempt failed; absent when none was made. */
      readonly reason?: string;
      readonly triedAt?: string;
    }
  | {
      readonly status: "enriched";
      /** The database of the latest enrichment. */
      readonly provider: string;
      readonly at: string;
      /** Every field an enrichment filled, sorted. */
      readonly fields: readonly SourceEditField[];
    };

export function enrichmentOf(
  records: readonly EnrichmentRecord[],
  sourceId: string,
): EnrichmentState {
  const mine = orderedSourceEdits(records).filter((record) => record.sourceId === sourceId);
  const enriched = mine.filter((record) => record.status === "enriched");
  const latest = enriched[enriched.length - 1];
  if (latest !== undefined)
    return {
      status: "enriched",
      provider: latest.provider as string,
      at: latest.ts,
      fields: [...new Set(enriched.flatMap((r) => r.changes.map((c) => c.field)))].sort(),
    };
  const failed = mine[mine.length - 1];
  return failed === undefined
    ? { status: "not_enriched" }
    : { status: "not_enriched", reason: failed.reason ?? "", triedAt: failed.ts };
}

/** The filled fields laid under the person's edits (which the caller folds next). */
export function foldEnrichments<
  S extends Pick<CatalogState, "sources" | "versions" | "authors" | "authorships">,
>(state: S, records: readonly EnrichmentRecord[]): S {
  const filled: FieldAssertion[] = records.filter((record) => record.changes.length > 0);
  return foldSourceEdits(state, filled, "enrichment");
}

/** The authorships a statement about a person is about: the work's author at that place, by the same name. */
function signedBy(
  state: Pick<CatalogState, "versions" | "authors" | "authorships">,
  sourceId: string,
): (person: EnrichedPerson) => { authorship: AuthorshipRecord; author: AuthorRecord }[] {
  const own = new Set(state.versions.filter((v) => v.sourceId === sourceId).map((v) => v.id));
  const signed = state.authorships.filter(({ sourceVersionId }) => own.has(sourceVersionId));
  const ids = new Set(signed.map(({ authorId }) => authorId));
  const authors = new Map(
    state.authors.filter(({ id }) => ids.has(id)).map((one) => [one.id, one]),
  );
  return (person) =>
    signed.flatMap((authorship) => {
      const author = authors.get(authorship.authorId);
      return author !== undefined &&
        authorship.position === person.position &&
        personNameKey(author.displayName) === personNameKey(person.name)
        ? [{ authorship, author }]
        : [];
    });
}

/** The ORCIDs and the affiliations laid where the entry has none. */
export function foldPeople<S extends Pick<CatalogState, "versions" | "authors" | "authorships">>(
  state: S,
  records: readonly EnrichmentRecord[],
): S {
  const told = records.filter(({ people }) => (people ?? []).length > 0);
  if (told.length === 0) return state;
  const authors = new Map<string, AuthorRecord>();
  const authorships = new Map<string, AuthorshipRecord>();
  // The works that were told of, each with what it needs, and not every list again for each.
  const wanted = new Set(told.map(({ sourceId }) => sourceId));
  const versions = grouped(
    state.versions.filter(({ sourceId }) => wanted.has(sourceId)),
    ({ sourceId }) => sourceId,
  );
  const signed = grouped(state.authorships, ({ sourceVersionId }) => sourceVersionId);
  const known = new Map(state.authors.map((one) => [one.id, one]));
  for (const { id, sourceId, people = [] } of told) {
    const own = versions.get(sourceId) ?? [];
    const theirs = own.flatMap((version) => signed.get(version.id) ?? []);
    const find = signedBy(
      {
        versions: own,
        authorships: theirs,
        authors: theirs.flatMap(({ authorId }) => known.get(authorId) ?? []),
      },
      sourceId,
    );
    for (const person of people)
      for (const { authorship, author } of find(person)) {
        let now = authors.get(author.id) ?? author;
        const origin = `enrichment:${id}`;
        if (person.openalex !== undefined && now.providerIds === undefined) {
          now = {
            ...now,
            providerIds: [
              { scheme: "openalex", value: person.openalex, origin, validationStatus: "declared" },
            ],
          };
          authors.set(author.id, now);
        }
        if (person.orcid !== undefined && now.orcids.length === 0)
          authors.set(author.id, {
            ...now,
            orcids: [
              {
                scheme: "orcid",
                value: person.orcid,
                origin,
                validationStatus: "normalized",
              },
            ],
          });
        const place = authorships.get(authorship.id) ?? authorship;
        if (person.affiliations !== undefined && (place.affiliations ?? []).length === 0)
          authorships.set(authorship.id, { ...place, affiliations: person.affiliations });
      }
  }
  return {
    ...state,
    authors: state.authors.map((one) => authors.get(one.id) ?? one),
    authorships: state.authorships.map((one) => authorships.get(one.id) ?? one),
  };
}

/** Of what a database states of the authors, what the entry does not say yet. */
function planPeople(
  state: CatalogState,
  sourceId: string,
  offered: readonly EnrichedPerson[],
): EnrichedPerson[] {
  const find = signedBy(state, sourceId);
  return offered.flatMap(({ position, name, orcid: stated, openalex, affiliations }) => {
    const mine = find({ position, name });
    const orcid = stated === undefined ? undefined : normalizeIdentifier("orcid", stated)?.value;
    const lacksOrcid = mine.some(({ author }) => author.orcids.length === 0);
    const lacksPlace = mine.some(({ authorship }) => (authorship.affiliations ?? []).length === 0);
    const person = {
      position,
      name,
      ...(orcid !== undefined && lacksOrcid ? { orcid } : {}),
      ...(openalex !== undefined && mine.some(({ author }) => author.providerIds === undefined)
        ? { openalex }
        : {}),
      ...(affiliations !== undefined && affiliations.length > 0 && lacksPlace
        ? { affiliations }
        : {}),
    };
    return "orcid" in person || "openalex" in person || "affiliations" in person ? [person] : [];
  });
}

/**
 * The fields of an answer that may be filled: the ones the entry does not state (`held`) and no person
 * edited or cleared. What a database says differently about a stated field is not applied.
 */
export function planEnrichment(input: {
  readonly held: Readonly<Partial<Record<SourceEditField, string | readonly string[]>>>;
  readonly edits: readonly SourceEditRecord[];
  readonly sourceId: string;
  readonly offered: Readonly<Partial<Record<SourceEditField, SourceEditValue>>>;
}): SourceEditChange[] {
  const edited = editsInForce(input.edits).get(input.sourceId);
  return SOURCE_EDIT_FIELDS.flatMap((field) => {
    const to = input.offered[field];
    if (to === undefined || to === null || input.held[field] !== undefined || edited?.has(field))
      return [];
    return [{ field, from: null, to }];
  });
}

/** What the databases were asked and said, as the caller's connector reports it. */
export interface EnrichmentAnswer {
  /** The database whose answer is used; absent when none answered. */
  readonly provider?: string;
  readonly fields: Readonly<Partial<Record<SourceEditField, SourceEditValue>>>;
  /** What it states of the authors, with the names as it writes them. */
  readonly people?: readonly EnrichedPerson[];
  readonly coverage: readonly EnrichmentCoverage[];
  /** Why nothing was filled, when no database answered. */
  readonly reason?: string;
}

export interface EnrichmentOutcome {
  /** `unchanged`: an earlier enrichment from the same database already holds this; nothing was written. */
  readonly status: "enriched" | "unchanged" | "failed";
  readonly recordId?: string;
  readonly filled: readonly SourceEditField[];
  /** How many authors it said something new of. */
  readonly people?: number;
  readonly problems: readonly string[];
}

/** Plan the answer against what the entry says now, and record the attempt unless it would repeat one. */
export const applyEnrichment = (root: string, draft: EnrichmentDraft): Promise<EnrichmentOutcome> =>
  inTurn(root, () => enrich(root, draft));

export interface EnrichmentDraft {
  readonly sourceId: string;
  readonly actor: { readonly id: string };
  readonly ts: string;
  readonly answer: EnrichmentAnswer;
}

async function enrich(root: string, draft: EnrichmentDraft): Promise<EnrichmentOutcome> {
  const { state } = loadCatalogState(root);
  if (!state.sources.some((source) => source.id === draft.sourceId))
    return { status: "failed", filled: [], problems: [`source ${draft.sourceId} does not exist`] };
  const { provider } = draft.answer;
  const changes =
    provider === undefined
      ? []
      : planEnrichment({
          held: sourceFieldsInForce(state, draft.sourceId),
          edits: state.sourceEdits,
          sourceId: draft.sourceId,
          offered: draft.answer.fields,
        });
  const repeats = state.enrichments.some(
    (record) =>
      record.sourceId === draft.sourceId &&
      record.status === "enriched" &&
      record.provider === provider,
  );
  // The authors as they will be once the fields are filled: a database may be the first to name them.
  const people =
    provider === undefined
      ? []
      : planPeople(
          changes.some(({ field }) => field === "authors")
            ? foldSourceEdits(
                state,
                [{ id: "EN-0000", sourceId: draft.sourceId, changes }],
                "enrichment",
              )
            : state,
          draft.sourceId,
          draft.answer.people ?? [],
        );
  if (provider !== undefined && changes.length === 0 && people.length === 0 && repeats)
    return { status: "unchanged", filled: [], problems: [] };

  const counters = new Counters();
  counters.seed("EN", idsOnDisk(root, ENRICHMENT_DIRECTORY));
  const id = counters.next("EN");
  const record: EnrichmentRecord = {
    recordVersion: 1,
    id,
    sourceId: draft.sourceId,
    actor: { id: draft.actor.id },
    ts: draft.ts,
    status: provider === undefined ? "failed" : "enriched",
    ...(provider === undefined ? {} : { provider }),
    changes,
    ...(people.length === 0 ? {} : { people }),
    coverage: draft.answer.coverage,
    ...(provider === undefined ? { reason: draft.answer.reason ?? "no database answered" } : {}),
  };
  const invalid = validateEnrichmentRecord(record);
  if (invalid.length > 0)
    return {
      status: "failed",
      filled: [],
      problems: invalid.map((problem) => `${problem.path} ${problem.message}`),
    };
  const committed = await commitRecordFile(root, {
    path: `${ENRICHMENT_DIRECTORY}/${id}.json`,
    record,
    actor: record.actor,
    instrument: "library.enrichment.v1",
    capabilityVersion: "library.adr0010",
    note:
      provider === undefined
        ? `enrichment of ${draft.sourceId} failed: ${record.reason} (${id})`
        : `enrichment of ${draft.sourceId} from ${provider}: ${[...changes.map((c) => c.field), ...(people.length === 0 ? [] : ["ORCID and affiliations"])].join(", ") || "nothing to fill"} (${id})`,
  });
  if (!committed.accepted) return { status: "failed", filled: [], problems: committed.problems };
  return {
    status: provider === undefined ? "failed" : "enriched",
    recordId: id,
    filled: changes.map((change) => change.field).sort(),
    ...(people.length === 0 ? {} : { people: people.length }),
    problems: [],
  };
}
