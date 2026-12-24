import { withPeople } from "./authors.js";
import { type BibliometricTable, bibliometrics } from "./bibliometrics.js";
import type { CatalogState } from "./catalog.js";
import { affiliationDecisionsByText, affiliationKey } from "./curation.js";
import { groupKeywordLabels } from "./keywords.js";
import { termsBySource } from "./network-terms.js";
import {
  buildBibliographicCoupling,
  buildCitation,
  buildCoauthorship,
  buildCocitation,
  buildKeywordCooccurrence,
  buildTermCooccurrence,
  type CountingMethod,
  type NetworkKind,
} from "./networks.js";
import { normalizeYear } from "./normalize.js";
import type { DescriptorRecord, SourceRecord, WorkKind } from "./records.js";

export interface DashboardSelection {
  readonly collectionId?: string | undefined;
  readonly yearFrom?: number | undefined;
  readonly yearTo?: number | undefined;
  readonly workKind?: WorkKind | "unknown" | undefined;
  readonly provider?: string;
}
export interface DashboardWorkQuery extends DashboardSelection {
  readonly dimension?: "venue" | "author" | "institution" | "country" | "keyword" | "term" | "kind";
  readonly key?: string;
  readonly offset?: number;
  readonly limit?: number;
}
export interface DashboardNetworkQuery extends DashboardSelection {
  readonly kind: NetworkKind;
  readonly entity?: "author" | "organisation" | "country" | "document" | "source";
  readonly counting?: CountingMethod;
  readonly minOccurrences?: number;
  readonly minLinkStrength?: number;
  readonly displayLimit?: number;
}
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const unique = (values: readonly string[]) => [...new Set(values)].sort(compare);
const ROW_LIMIT = 100;

export interface ProjectCatalogInput {
  readonly libraryId: string;
  readonly state: CatalogState;
}
export interface ProjectCatalogWinner {
  readonly libraryId: string;
  readonly record: SourceRecord;
}
export interface ProjectCatalogDuplicate {
  readonly winnerLibraryId: string;
  readonly winnerSourceId: string;
  readonly libraryId: string;
  readonly sourceId: string;
}

function normalizedDoi(value: string): string | undefined {
  const doi = value
    .trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "")
    .trim()
    .toLowerCase();
  return /^10\.\d{4,9}\/\S+$/.test(doi) ? doi : undefined;
}

/** Selects one first-in-project-order record per DOI/OpenAlex identity group. */
export function composeProjectCatalogs(inputs: readonly ProjectCatalogInput[]) {
  const entries = inputs.flatMap((input) =>
    input.state.sources.map((record) => ({ libraryId: input.libraryId, record })),
  );
  const parent = entries.map((_, index) => index);
  const find = (index: number): number => {
    if (parent[index] === index) return index;
    const root = find(parent[index] ?? index);
    parent[index] = root;
    return root;
  };
  const union = (a: number, b: number) => {
    const left = find(a),
      right = find(b);
    if (left !== right) parent[right] = left;
  };
  const identities = new Map<string, number>();
  entries.forEach(({ record }, index) => {
    for (const assertion of record.externalIds) {
      const value =
        assertion.scheme === "doi"
          ? normalizedDoi(assertion.value)
          : assertion.scheme === "openalex"
            ? assertion.value
            : undefined;
      if (value === undefined) continue;
      const key = `${assertion.scheme}:${value}`;
      const prior = identities.get(key);
      if (prior === undefined) identities.set(key, index);
      else union(index, prior);
    }
  });
  const firstByGroup = new Map<number, number>();
  entries.forEach((_, index) => {
    const root = find(index);
    if (!firstByGroup.has(root)) firstByGroup.set(root, index);
  });
  const winners: ProjectCatalogWinner[] = [];
  const duplicates: ProjectCatalogDuplicate[] = [];
  entries.forEach((entry, index) => {
    const winnerIndex = firstByGroup.get(find(index));
    const winner = winnerIndex === undefined ? undefined : entries[winnerIndex];
    if (winner === undefined) throw new Error(`no catalog winner for entry ${index}`);
    if (winnerIndex === index) winners.push(entry);
    else
      duplicates.push({
        winnerLibraryId: winner.libraryId,
        winnerSourceId: winner.record.id,
        libraryId: entry.libraryId,
        sourceId: entry.record.id,
      });
  });
  return { winners, duplicates };
}

const projectKey = (libraryId: string, id: string) => `${libraryId}\u0000${id}`;
const projectId = (libraryId: string, id: string) => `${libraryId}::${id}`;

/**
 * Builds one dashboard-only catalog from the first project-order record for each DOI/OpenAlex
 * identity. Every library-local key is namespaced, so unrelated records with equal local ids never
 * collide. Duplicate records contribute provenance only; all analytical metadata comes from winner.
 */
export function mergeProjectCatalogs(recorded: readonly ProjectCatalogInput[]) {
  // The authors a person said are one count as one (ADR-0011 decision 5), each in its library.
  const inputs = recorded.map((input) => ({ ...input, state: withPeople(input.state) }));
  const composition = composeProjectCatalogs(inputs);
  const winnersByLibrary = new Map<string, Set<string>>();
  const sources = composition.winners.map(({ libraryId, record }) => {
    const ids = winnersByLibrary.get(libraryId) ?? new Set<string>();
    ids.add(record.id);
    winnersByLibrary.set(libraryId, ids);
    return { libraryId, sourceId: record.id, mergedId: projectId(libraryId, record.id) };
  });
  const sourceIdMap = new Map<string, string>();
  for (const source of sources)
    sourceIdMap.set(projectKey(source.libraryId, source.sourceId), source.mergedId);
  for (const duplicate of composition.duplicates) {
    const winner = sources.find(
      (item) =>
        item.libraryId === duplicate.winnerLibraryId && item.sourceId === duplicate.winnerSourceId,
    );
    if (winner)
      sourceIdMap.set(projectKey(duplicate.libraryId, duplicate.sourceId), winner.mergedId);
  }

  const state: CatalogState = {
    sources: [],
    assets: [],
    concepts: [],
    versions: [],
    authors: [],
    authorships: [],
    keywordLabels: [],
    pending: [],
    edges: [],
    mentions: [],
    imports: [],
    identityEvents: [],
    descriptors: [],
    acquisitions: [],
  };
  const merged = {
    sources: [] as CatalogState["sources"][number][],
    assets: [] as CatalogState["assets"][number][],
    versions: [] as CatalogState["versions"][number][],
    authors: [] as CatalogState["authors"][number][],
    authorships: [] as CatalogState["authorships"][number][],
    keywordLabels: [] as CatalogState["keywordLabels"][number][],
    edges: [] as CatalogState["edges"][number][],
    mentions: [] as CatalogState["mentions"][number][],
    imports: [] as CatalogState["imports"][number][],
    descriptors: [] as NonNullable<CatalogState["descriptors"]>[number][],
    acquisitions: [] as NonNullable<CatalogState["acquisitions"]>[number][],
  };
  for (const input of inputs) {
    const sourceIds = winnersByLibrary.get(input.libraryId) ?? new Set<string>();
    const sourceKeyMap = (id: string) =>
      sourceIdMap.get(projectKey(input.libraryId, id)) ?? projectId(input.libraryId, id);
    const versionIds = new Set(
      input.state.versions
        .filter((record) => sourceIds.has(record.sourceId))
        .map((record) => record.id),
    );
    const versionKeyMap = (id: string) => projectId(input.libraryId, id);
    const authorIds = new Set(
      input.state.authorships
        .filter((record) => versionIds.has(record.sourceVersionId))
        .map((record) => record.authorId),
    );
    const keywordIds = new Set(
      input.state.sources
        .filter((record) => sourceIds.has(record.id))
        .flatMap((record) => record.keywordLabels),
    );
    const importIds = new Set<string>();
    const remapProvenance = (value: {
      readonly importId: string;
      readonly origin: string;
      readonly fieldOrigins?: Readonly<Record<string, string>>;
    }) => ({ ...value, importId: projectId(input.libraryId, value.importId) });
    const localSources = input.state.sources.filter((record) => sourceIds.has(record.id));
    for (const record of localSources)
      merged.sources.push({
        ...record,
        id: sourceKeyMap(record.id),
        collectionIds: record.collectionIds.map((id) => projectId(input.libraryId, id)),
        keywordLabels: record.keywordLabels.map((id) => projectId(input.libraryId, id)),
        provenance: remapProvenance(record.provenance),
      });
    for (const record of input.state.versions)
      if (sourceIds.has(record.sourceId))
        merged.versions.push({
          ...record,
          id: versionKeyMap(record.id),
          sourceId: sourceKeyMap(record.sourceId),
          relations: record.relations.map((relation) => ({
            ...relation,
            targetVersionId: versionKeyMap(relation.targetVersionId),
          })),
          assetIds: record.assetIds.map((id) => projectId(input.libraryId, id)),
          provenance: remapProvenance(record.provenance),
        });
    for (const record of input.state.assets)
      if (versionIds.has(record.sourceVersionId))
        merged.assets.push({
          ...record,
          id: projectId(input.libraryId, record.id),
          sourceVersionId: versionKeyMap(record.sourceVersionId),
          provenance: remapProvenance(record.provenance),
        });
    for (const record of input.state.authors)
      if (authorIds.has(record.id))
        merged.authors.push({
          ...record,
          id: projectId(input.libraryId, record.id),
          provenance: remapProvenance(record.provenance),
        });
    for (const record of input.state.authorships)
      if (versionIds.has(record.sourceVersionId))
        merged.authorships.push({
          ...record,
          id: projectId(input.libraryId, record.id),
          sourceVersionId: versionKeyMap(record.sourceVersionId),
          authorId: projectId(input.libraryId, record.authorId),
          provenance: remapProvenance(record.provenance),
        });
    for (const record of input.state.keywordLabels)
      if (keywordIds.has(record.id))
        merged.keywordLabels.push({
          ...record,
          id: projectId(input.libraryId, record.id),
          provenance: remapProvenance(record.provenance),
        });
    for (const record of input.state.edges)
      if (versionIds.has(record.citingVersionId))
        merged.edges.push({
          ...record,
          id: projectId(input.libraryId, record.id),
          citingVersionId: versionKeyMap(record.citingVersionId),
          citedSourceId: sourceKeyMap(record.citedSourceId),
          ...(record.citedVersionId === undefined
            ? {}
            : { citedVersionId: versionKeyMap(record.citedVersionId) }),
          mentionIds: record.mentionIds.map((id) => projectId(input.libraryId, id)),
          provenance: remapProvenance(record.provenance),
        });
    for (const record of input.state.mentions)
      if (record.citingVersionId !== undefined && versionIds.has(record.citingVersionId))
        merged.mentions.push({
          ...record,
          id: projectId(input.libraryId, record.id),
          citingVersionId: versionKeyMap(record.citingVersionId),
          importId: projectId(input.libraryId, record.importId),
          ...(record.edgeId === undefined
            ? {}
            : { edgeId: projectId(input.libraryId, record.edgeId) }),
        });
    for (const record of input.state.descriptors ?? [])
      if (sourceIds.has(record.sourceId))
        merged.descriptors.push({
          ...record,
          id: projectId(input.libraryId, record.id),
          sourceId: sourceKeyMap(record.sourceId),
          importId: projectId(input.libraryId, record.importId),
          provenance: remapProvenance(record.provenance),
        });
    for (const record of input.state.acquisitions ?? [])
      if (sourceIds.has(record.sourceId))
        merged.acquisitions.push({
          ...record,
          id: projectId(input.libraryId, record.id),
          sourceId: sourceKeyMap(record.sourceId),
          ...(record.versionId === undefined ? {} : { versionId: versionKeyMap(record.versionId) }),
          ...(record.assetIds === undefined
            ? {}
            : { assetIds: record.assetIds.map((id) => projectId(input.libraryId, id)) }),
          provenance: remapProvenance(record.provenance),
        });
    for (const record of input.state.imports)
      if (importIds.has(record.id))
        merged.imports.push({ ...record, id: projectId(input.libraryId, record.id) });
  }
  return {
    state: { ...state, ...merged },
    sources,
    duplicates: composition.duplicates,
  };
}

/** Descriptor dates must be real ISO calendar dates, not Date.parse's rollover guesses. */
function snapshotTime(asOf: string): number | undefined {
  if (
    !/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.test(
      asOf,
    )
  )
    return;
  const time = Date.parse(asOf);
  const calendar = Date.parse(`${asOf.slice(0, 10)}T00:00:00Z`);
  if (
    !Number.isFinite(time) ||
    !Number.isFinite(calendar) ||
    new Date(calendar).toISOString().slice(0, 10) !== asOf.slice(0, 10)
  )
    return;
  return time;
}
/** A snapshot time that is NaN when invalid, so comparisons behave as they do with `undefined`. */
function timeOf(asOf: string): number {
  return snapshotTime(asOf) ?? Number.NaN;
}
function validSnapshot(record: DescriptorRecord) {
  return (
    Number.isSafeInteger(record.fields.citations) &&
    (record.fields.citations ?? -1) >= 0 &&
    snapshotTime(record.asOf) !== undefined
  );
}

const BUCKET_FLOORS = [0, 1, 10, 50, 100];
const BUCKET_CEILINGS = [1, 10, 50, 100, Number.POSITIVE_INFINITY];

function groupBy<T>(items: readonly T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const id = key(item);
    const group = groups.get(id) ?? [];
    group.push(item);
    groups.set(id, group);
  }
  return groups;
}

/** Facts use the same year ordering, keyword grouping and affiliation decisions as bibliometrics. */
function facts(state: CatalogState) {
  const versionsBySource = groupBy(state.versions, (v) => v.sourceId);
  const authorshipsByVersion = groupBy(state.authorships, (a) => a.sourceVersionId);
  const edgesByVersion = groupBy(state.edges, (e) => e.citingVersionId);
  const forms = new Map(
    groupKeywordLabels(state.keywordLabels).flatMap((group) =>
      group.labelIds.map((id) => [id, group.normalForm] as const),
    ),
  );
  const decisions = affiliationDecisionsByText(state);
  return state.sources.map((source) => {
    const versions = versionsBySource.get(source.id) ?? [];
    const earliest = versions
      .filter((v) => normalizeYear(v.issued ?? "") !== undefined)
      .sort(
        (a, b) => compare(a.issued?.trim() ?? "", b.issued?.trim() ?? "") || compare(a.id, b.id),
      )[0];
    const year = normalizeYear(earliest?.issued ?? "");
    const authorships = versions.flatMap((v) => authorshipsByVersion.get(v.id) ?? []);
    const affiliations = authorships.flatMap((a) =>
      (a.affiliations ?? []).map((affiliation) => {
        const decision =
          affiliation.ror === undefined
            ? decisions.get(affiliationKey(affiliation.text))
            : undefined;
        return {
          institution: affiliation.ror ?? decision?.ror ?? affiliation.text,
          country: affiliation.country ?? decision?.country,
        };
      }),
    );
    return {
      sourceId: source.id,
      title: source.title,
      workKind: source.workKind ?? ("unknown" as const),
      ...(year === undefined ? {} : { year }),
      venues: unique(versions.flatMap((v) => (v.container === undefined ? [] : [v.container]))),
      authorIds: unique(authorships.map((a) => a.authorId)),
      institutions: unique(affiliations.map((a) => a.institution)),
      countries: unique(affiliations.flatMap((a) => (a.country === undefined ? [] : [a.country]))),
      keywords: unique(
        source.keywordLabels.flatMap((id) => {
          const form = forms.get(id);
          return form === undefined ? [] : [form];
        }),
      ),
      collectionIds: unique(source.collectionIds),
      versions: versions.length,
      authorships: authorships.length,
      references: unique(
        versions.flatMap((v) => (edgesByVersion.get(v.id) ?? []).map((e) => e.citedSourceId)),
      ).length,
    };
  });
}

/** Restrict dependents by citing source, NOT cited endpoint: external targets still affect weights. */
export function selectDashboard(
  state: CatalogState,
  options: DashboardSelection = {},
): CatalogState {
  const selected = new Set(selectedFacts(state, options).map((w) => w.sourceId));
  const sources = state.sources.filter((s) => selected.has(s.id));
  const versions = state.versions.filter((v) => selected.has(v.sourceId));
  const versionIds = new Set(versions.map((v) => v.id));
  const authorships = state.authorships.filter((a) => versionIds.has(a.sourceVersionId));
  const authorIds = new Set(authorships.map((a) => a.authorId));
  const keywordIds = new Set(sources.flatMap((s) => s.keywordLabels));
  const edges = state.edges.filter((e) => versionIds.has(e.citingVersionId));
  const descriptors = (state.descriptors ?? []).filter((d) => selected.has(d.sourceId));
  const assets = state.assets.filter((a) => versionIds.has(a.sourceVersionId));
  const importIds = new Set(
    [...sources, ...versions, ...authorships, ...edges, ...descriptors, ...assets].map(
      (r) => r.provenance.importId,
    ),
  );
  return {
    ...state,
    sources,
    versions,
    authorships,
    edges,
    descriptors,
    assets,
    authors: state.authors.filter((a) => authorIds.has(a.id)),
    keywordLabels: state.keywordLabels.filter((k) => keywordIds.has(k.id)),
    concepts: [], // Dashboard keywords are metadata normal forms, never project concepts.
    imports: state.imports.filter((i) => importIds.has(i.id)),
    mentions: state.mentions.filter(
      (m) => m.citingVersionId !== undefined && versionIds.has(m.citingVersionId),
    ),
    pending: [],
    identityEvents: [],
    acquisitions: (state.acquisitions ?? []).filter((a) => selected.has(a.sourceId)),
  };
}
function selectedFacts(state: CatalogState, options: DashboardSelection) {
  return facts(state).filter(
    (w) =>
      (options.collectionId === undefined || w.collectionIds.includes(options.collectionId)) &&
      (options.workKind === undefined || w.workKind === options.workKind) &&
      (options.yearFrom === undefined || (w.year !== undefined && w.year >= options.yearFrom)) &&
      (options.yearTo === undefined || (w.year !== undefined && w.year <= options.yearTo)),
  );
}
function snapshots(state: CatalogState, provider: string | null) {
  const latest = new Map<string, DescriptorRecord>();
  for (const d of state.descriptors ?? []) {
    if (d.provider !== provider || !validSnapshot(d)) continue;
    const prior = latest.get(d.sourceId);
    if (
      prior === undefined ||
      timeOf(d.asOf) > timeOf(prior.asOf) ||
      (snapshotTime(d.asOf) === snapshotTime(prior.asOf) && compare(d.id, prior.id) > 0)
    )
      latest.set(d.sourceId, d);
  }
  return latest;
}
function choices(state: CatalogState) {
  const works = facts(state);
  const ids = new Set(state.sources.map((s) => s.id));
  return {
    collections: unique(works.flatMap((w) => w.collectionIds)),
    years: [...new Set(works.flatMap((w) => (w.year === undefined ? [] : [w.year])))].sort(
      (a, b) => a - b,
    ),
    workKinds: unique(works.map((w) => w.workKind)),
    providers: unique(
      (state.descriptors ?? [])
        .filter((d) => ids.has(d.sourceId) && validSnapshot(d))
        .map((d) => d.provider),
    ),
  };
}
function table(
  keys: readonly (readonly string[])[],
  note: string,
  unknown?: string,
): BibliometricTable {
  const counts = new Map<string, number>();
  for (const list of keys)
    for (const key of new Set(list)) counts.set(key, (counts.get(key) ?? 0) + 1);
  const counted = keys.filter(
    (list) => list.length > 0 && (unknown === undefined || !list.includes(unknown)),
  ).length;
  return {
    rows: [...counts]
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count || compare(a.key, b.key)),
    counted,
    missing: keys.length - counted,
    note,
  };
}

const regionNames = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
function countryLabel(key: string): string {
  const name = /^[A-Z]{2}$/.test(key) && key !== "ZZ" ? regionNames.of(key) : undefined;
  return name ?? `Country name unavailable · ${key}`;
}

/** Labels are held assertions, not identity inference or a network lookup. Keys remain unchanged. */
function institutionLabels(state: CatalogState): Map<string, string> {
  const decisions = affiliationDecisionsByText(state);
  const candidates = state.authorships
    .flatMap((item) =>
      (item.affiliations ?? []).flatMap((affiliation) => {
        const decision =
          affiliation.ror === undefined
            ? decisions.get(affiliationKey(affiliation.text))
            : undefined;
        const key = affiliation.ror ?? decision?.ror ?? affiliation.text;
        const label = decision?.name?.trim() || affiliation.text.trim();
        return label && label.replace(/^https?:\/\/ror\.org\//i, "") !== key
          ? [{ key, label, priority: decision?.name?.trim() ? 0 : 1 }]
          : [];
      }),
    )
    .sort((a, b) => a.priority - b.priority || compare(a.label, b.label));
  const labels = new Map<string, string>();
  for (const candidate of candidates)
    if (!labels.has(candidate.key)) labels.set(candidate.key, candidate.label);
  return labels;
}

/** Pure read-only dashboard. Rankings are top 100; work-level year/type/venue distributions are complete. */
export function dashboard(state: CatalogState, options: DashboardSelection = {}) {
  const available = choices(state);
  const selected = selectDashboard(state, options);
  const works = facts(selected);
  const metrics = bibliometrics(selected, { top: ROW_LIMIT });
  const labels = institutionLabels(selected);
  const provider = options.provider ?? available.providers[0] ?? null;
  const latest = snapshots(selected, provider);
  const cited = works
    .flatMap((w) => {
      const d = latest.get(w.sourceId);
      return d === undefined
        ? []
        : [
            {
              sourceId: w.sourceId,
              title: w.title,
              ...(w.year === undefined ? {} : { year: w.year }),
              count: d.fields.citations ?? 0,
              asOf: d.asOf,
              descriptorId: d.id,
            },
          ];
    })
    .sort((a, b) => b.count - a.count || compare(a.sourceId, b.sourceId));
  const dates = cited.map((r) => r.asOf).sort((a, b) => timeOf(a) - timeOf(b) || compare(a, b));
  const dated = works.flatMap((w) => (w.year === undefined ? [] : [w.year])).sort((a, b) => a - b);
  const byYear = table(
    works.map((w) => (w.year === undefined ? [] : [String(w.year)])),
    metrics.byYear.note,
  );
  const byKind = table(
    works.map((w) => [w.workKind]),
    "Once per source; unknown kind is explicit and included in rows, missing from kind coverage.",
    "unknown",
  );
  const byVenue = table(
    works.map((w) => w.venues),
    "Count once per unique container per source across all versions; rows overlap. Missing denominator: selected sources without any declared container.",
  );
  const coverage = [
    ["year", byYear.counted],
    ["kind", byKind.counted],
    ["venue", byVenue.counted],
    ["keywords", metrics.byKeyword.counted],
    ["references", works.filter((w) => w.references > 0).length],
    ["citations", cited.length],
  ].map(([key, count]) => ({
    key: key as string,
    counted: count as number,
    missing: works.length - (count as number),
    denominator: works.length,
  }));
  return {
    selectedWorks: works.length,
    period: dated.length === 0 ? null : { from: dated[0] ?? 0, to: dated[dated.length - 1] ?? 0 },
    representedAuthors: new Set(works.flatMap((w) => w.authorIds)).size,
    authorships: selected.authorships.length,
    distinctVenues: new Set(works.flatMap((w) => w.venues)).size,
    undatedExcluded:
      options.yearFrom === undefined && options.yearTo === undefined
        ? 0
        : selectedFacts(state, { ...options, yearFrom: undefined, yearTo: undefined }).filter(
            (w) => w.year === undefined,
          ).length,
    choices: available,
    rankingLimit: ROW_LIMIT,
    byYear: { ...byYear, rows: [...byYear.rows].sort((a, b) => Number(a.key) - Number(b.key)) },
    byKind,
    byVenue,
    byAuthor: metrics.byAuthor,
    byInstitution: {
      ...metrics.byInstitution,
      rows: metrics.byInstitution.rows.map((row) => ({
        ...row,
        label:
          labels.get(row.key) ??
          (/^0[0-9a-z]{8}$/.test(row.key)
            ? `Institution name unavailable · ROR ${row.key}`
            : row.key),
      })),
    },
    byCountry: {
      ...metrics.byCountry,
      rows: metrics.byCountry.rows.map((row) => ({ ...row, label: countryLabel(row.key) })),
    },
    byKeyword: metrics.byKeyword,
    citations: {
      provider,
      counted: cited.length,
      missing: works.length - cited.length,
      dateRange:
        dates.length === 0 ? null : { from: dates[0] ?? "", to: dates[dates.length - 1] ?? "" },
      rows: cited.slice(0, ROW_LIMIT),
      truncated: cited.length > ROW_LIMIT,
      distribution: ["0", "1–9", "10–49", "50–99", "100+"].map((key, i) => ({
        key,
        count: cited.filter(
          (r) => r.count >= (BUCKET_FLOORS[i] ?? 0) && r.count < (BUCKET_CEILINGS[i] ?? 0),
        ).length,
      })),
      note: "Latest valid citation assertion per source from one provider; missing is not zero. Dates are per assertion, not a time series. Providers are never summed.",
    },
    coverage,
  };
}

/** Stable source-id pages for ranking drill-down and actual selection export; never a catalog dump. */
export function dashboardWorks(state: CatalogState, options: DashboardWorkQuery = {}) {
  const selected = selectDashboard(state, options);
  const provider = options.provider ?? choices(state).providers[0] ?? null;
  const latest = snapshots(selected, provider);
  const terms = options.dimension === "term" ? termsBySource(selected) : undefined;
  const matches = facts(selected)
    .filter((w) => {
      if (options.dimension === undefined) return true;
      const fields: Record<NonNullable<DashboardWorkQuery["dimension"]>, readonly string[]> = {
        venue: w.venues,
        author: w.authorIds,
        institution: w.institutions,
        country: w.countries,
        keyword: w.keywords,
        term: [...(terms?.get(w.sourceId) ?? [])],
        kind: [w.workKind],
      };
      return fields[options.dimension].includes(options.key ?? "");
    })
    .sort((a, b) => compare(a.sourceId, b.sourceId));
  const offset = Math.max(0, Math.floor(options.offset ?? 0));
  const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 100)));
  const rows = matches.slice(offset, offset + limit).map((w) => {
    const d = latest.get(w.sourceId);
    return {
      ...w,
      citation:
        d === undefined
          ? null
          : {
              provider: d.provider,
              count: d.fields.citations ?? 0,
              asOf: d.asOf,
              descriptorId: d.id,
            },
    };
  });
  return {
    total: matches.length,
    offset,
    limit,
    nextOffset: offset + rows.length < matches.length ? offset + rows.length : null,
    rows,
  };
}

/** Delegate ALL graph accumulation/weighting/coverage to the existing builders. */
export function dashboardNetwork(state: CatalogState, options: DashboardNetworkQuery) {
  const selected = selectDashboard(state, options);
  const common = {
    ...(options.counting === undefined ? {} : { counting: options.counting }),
    ...(options.minOccurrences === undefined ? {} : { minOccurrences: options.minOccurrences }),
    ...(options.minLinkStrength === undefined ? {} : { minLinkStrength: options.minLinkStrength }),
  };
  const built =
    options.kind === "coauthorship"
      ? buildCoauthorship(selected, {
          ...common,
          ...(options.entity === undefined
            ? {}
            : { entity: options.entity as "author" | "organisation" | "country" }),
        })
      : options.kind === "keyword-cooccurrence"
        ? buildKeywordCooccurrence(selected, { ...common, expansion: "normal-form" })
        : options.kind === "term-cooccurrence"
          ? buildTermCooccurrence(selected, common)
          : {
              citation: buildCitation,
              cocitation: buildCocitation,
              "bibliographic-coupling": buildBibliographicCoupling,
            }[options.kind](selected, {
              ...common,
              ...(options.entity === undefined
                ? {}
                : { entity: options.entity as "document" | "source" | "author" }),
            });
  const labels = institutionLabels(selected);
  const network =
    options.kind === "coauthorship" &&
    (options.entity === "country" || options.entity === "organisation")
      ? {
          ...built,
          items: built.items.map((item) => ({
            ...item,
            label:
              options.entity === "country"
                ? countryLabel(item.id)
                : (labels.get(item.id) ?? `Institution name unavailable · ROR ${item.id}`),
          })),
        }
      : built;
  const items = [...network.items]
    .sort((a, b) => b.weight - a.weight || compare(a.id, b.id))
    .slice(0, options.displayLimit ?? 20);
  const ids = new Set(items.map((n) => n.id));
  const links = network.links.filter((l) => ids.has(l.source) && ids.has(l.target));
  return {
    network,
    visualization: {
      items,
      links,
      omittedItems: network.items.length - items.length,
      omittedLinks: network.links.length - links.length,
    },
  };
}
