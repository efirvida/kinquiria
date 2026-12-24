/**
 * Two references of one work shown as one, and split again (ADR-0005, amendment of 2026-12-24).
 *
 * WHERE IT LIVES: the decision is an `IdentityEvent` of `library/identity` with `kept` (identity-ops.ts).
 * No source, version, asset, note, claim or citation is rewritten; the ids both references had stay theirs.
 *
 * HOW IT IS READ: `foldMerges` lays the merges in force over the loaded records, the way `foldExclusions` lays
 * exclusions. The reference folded away leaves the list, and what belongs to it (its PDFs, identifiers,
 * keywords, collections, citations, what databases answered, its history) is read as the other's. Its old
 * id still finds the reference (`LibraryCatalog.resolve`). A split takes the merge out of force: both
 * references are what their own records say.
 *
 * WHAT IT SHOWS: the reference that stays says what it said, except the fields the person kept from the other
 * one and the fields only the other one has. A field edited after the merge says what the edit says.
 */
import type { JoinInForce } from "@kinquiria/ledger";
import type { CatalogState } from "./catalog.js";
import type { DoiMatchRecord } from "./doi-matches.js";
import type { EnrichmentRecord } from "./enrichments.js";
import type { RetractionCheckRecord, RetractionDecisionRecord } from "./retractions.js";
import {
  foldSourceEdits,
  SOURCE_EDIT_FIELDS,
  type SourceEditChange,
  type SourceEditRecord,
  sameEditValue,
  sourceFieldsInForce,
} from "./source-edits.js";

type Mergeable = CatalogState & {
  readonly sourceEdits: readonly SourceEditRecord[];
  readonly enrichments: readonly EnrichmentRecord[];
  readonly retractionChecks: readonly RetractionCheckRecord[];
  readonly retractionDecisions: readonly RetractionDecisionRecord[];
  readonly doiMatches: readonly DoiMatchRecord[];
};

const unique = <T>(items: readonly T[]): T[] => [...new Set(items)];

/** The fields both references state, and state differently: what a person chooses between. */
export function differingFields(
  state: Parameters<typeof sourceFieldsInForce>[0],
  ids: readonly [string, string],
): {
  field: SourceEditChange["field"];
  values: [string | readonly string[], string | readonly string[]];
}[] {
  const [mine, theirs] = [sourceFieldsInForce(state, ids[0]), sourceFieldsInForce(state, ids[1])];
  return SOURCE_EDIT_FIELDS.flatMap((field) => {
    const [a, b] = [mine[field], theirs[field]];
    return a === undefined || b === undefined || sameEditValue(a, b)
      ? []
      : [{ field, values: [a, b] as [typeof a, typeof b] }];
  });
}

function join<S extends Mergeable>(state: S, { from, to, event }: JoinInForce): S {
  const survivor = state.sources.find(({ id }) => id === to);
  const other = state.sources.find(({ id }) => id === from);
  if (survivor === undefined || other === undefined) return state;

  const mine = sourceFieldsInForce(state, to);
  const theirs = sourceFieldsInForce(state, from);
  const editedLater = new Set(
    state.sourceEdits
      .filter(({ sourceId, ts }) => sourceId === to && ts >= event.ts)
      .flatMap(({ changes }) => changes.map(({ field }) => field)),
  );
  const taken = SOURCE_EDIT_FIELDS.filter(
    (field) =>
      theirs[field] !== undefined &&
      !editedLater.has(field) &&
      (mine[field] === undefined || event.kept?.[field] === from),
  );

  // Fields are laid over the reference as an edit is; its authors are re-pointed, so a person stays the same person.
  const changes = taken
    .filter((field) => field !== "authors")
    .map((field) => ({ field, from: mine[field] ?? null, to: theirs[field] ?? null }));
  const laid =
    changes.length === 0
      ? state
      : foldSourceEdits(state, [{ id: event.id, sourceId: to, changes }], "person");
  const shown = laid.sources.find(({ id }) => id === to) ?? survivor;

  const known = new Set(shown.externalIds.map(({ scheme, value }) => `${scheme}:${value}`));
  const externalIds = [
    ...shown.externalIds,
    ...[...survivor.externalIds, ...other.externalIds].filter(({ scheme, value }) => {
      const key = `${scheme}:${value}`;
      return !known.has(key) && known.add(key);
    }),
  ];

  const own = laid.versions.filter(({ sourceId }) => sourceId === to);
  const theirVersions = laid.versions.filter(({ sourceId }) => sourceId === from);
  // The versions of the other reference bring their files; what they say of the work is said above.
  const brought = theirVersions.map(
    ({
      issued: _issued,
      container: _container,
      abstract: _abstract,
      volume: _volume,
      pages: _pages,
      publisher: _publisher,
      entryType: _entryType,
      ...version
    }) => ({ ...version, sourceId: to }),
  );
  const ownIds = new Set(own.map(({ id }) => id));
  const theirIds = new Set(theirVersions.map(({ id }) => id));
  const authored = (ids: ReadonlySet<string>) =>
    laid.versions.find(
      ({ id }) => ids.has(id) && laid.authorships.some((a) => a.sourceVersionId === id),
    );
  const place = authored(ownIds) ?? own[0];
  const source = authored(theirIds);
  const authorships = laid.authorships.flatMap((item) => {
    if (theirIds.has(item.sourceVersionId))
      return taken.includes("authors") && item.sourceVersionId === source?.id && place !== undefined
        ? [{ ...item, sourceVersionId: place.id }]
        : [];
    return taken.includes("authors") && ownIds.has(item.sourceVersionId) ? [] : [item];
  });

  const mineNow = <T extends { readonly sourceId: string }>(records: readonly T[]): T[] =>
    records.map((record) => (record.sourceId === from ? { ...record, sourceId: to } : record));
  const cited = new Set<string>();
  return {
    ...laid,
    sources: laid.sources
      .filter(({ id }) => id !== from)
      .map((record) =>
        record.id === to
          ? {
              ...record,
              externalIds,
              keywordLabels: unique([...record.keywordLabels, ...other.keywordLabels]),
              collectionIds: unique([...record.collectionIds, ...other.collectionIds]),
            }
          : record,
      ),
    versions: laid.versions.flatMap((version) =>
      version.sourceId === from
        ? []
        : version.id === own.at(-1)?.id
          ? [version, ...brought]
          : [version],
    ),
    authorships,
    // A reference does not cite itself, and a work that cited both cites it once.
    edges: laid.edges.flatMap((edge) => {
      const citedSourceId = edge.citedSourceId === from ? to : edge.citedSourceId;
      const citing = ownIds.has(edge.citingVersionId) || theirIds.has(edge.citingVersionId);
      const key = `${citing ? to : edge.citingVersionId}>${citedSourceId}`;
      if ((citedSourceId === to || citing) && cited.has(key)) return [];
      cited.add(key);
      return citing && citedSourceId === to
        ? []
        : [citedSourceId === edge.citedSourceId ? edge : { ...edge, citedSourceId }];
    }),
    imports: laid.imports.map((record) =>
      record.resolutions?.some(({ sourceId }) => sourceId === from)
        ? {
            ...record,
            resolutions: record.resolutions.map((one) =>
              one.sourceId === from ? { ...one, sourceId: to } : one,
            ),
          }
        : record,
    ),
    ...(laid.descriptors === undefined ? {} : { descriptors: mineNow(laid.descriptors) }),
    ...(laid.acquisitions === undefined ? {} : { acquisitions: mineNow(laid.acquisitions) }),
    sourceEdits: mineNow(laid.sourceEdits),
    enrichments: mineNow(laid.enrichments),
    retractionDecisions: mineNow(laid.retractionDecisions),
    doiMatches: mineNow(laid.doiMatches),
    retractionChecks: laid.retractionChecks.map((check) => ({
      ...check,
      answers: mineNow(check.answers),
      ...(check.unknown === undefined
        ? {}
        : { unknown: check.unknown.map((id) => (id === from ? to : id)) }),
    })),
  };
}

/** The record state with the merges in force laid over it, in the order they were made. */
export const foldMerges = <S extends Mergeable>(state: S, joins: readonly JoinInForce[]): S =>
  joins.reduce(join, state);
