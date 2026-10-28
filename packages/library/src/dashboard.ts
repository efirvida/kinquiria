import { bibliometrics, type BibliometricTable } from "./bibliometrics.js";
import type { CatalogState } from "./catalog.js";
import { affiliationDecisionsByText, affiliationKey } from "./curation.js";
import { groupKeywordLabels } from "./keywords.js";
import {
  buildBibliographicCoupling, buildCitation, buildCoauthorship, buildCocitation,
  buildKeywordCooccurrence, type CountingMethod, type NetworkKind,
} from "./networks.js";
import { normalizeYear } from "./normalize.js";
import type { DescriptorRecord, WorkKind } from "./records.js";

export interface DashboardSelection {
  readonly collectionId?: string | undefined;
  readonly yearFrom?: number | undefined;
  readonly yearTo?: number | undefined;
  readonly workKind?: WorkKind | "unknown" | undefined;
  readonly provider?: string;
}
export interface DashboardWorkQuery extends DashboardSelection {
  readonly dimension?: "venue" | "author" | "institution" | "country" | "keyword" | "kind";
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
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const unique = (values: readonly string[]) => [...new Set(values)].sort(compare);
const ROW_LIMIT = 100;

/** Descriptor dates must be real ISO calendar dates, not Date.parse's rollover guesses. */
function snapshotTime(asOf: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.test(asOf)) return;
  const time = Date.parse(asOf);
  const calendar = Date.parse(`${asOf.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(time) || !Number.isFinite(calendar) || new Date(calendar).toISOString().slice(0, 10) !== asOf.slice(0, 10)) return;
  return time;
}
function validSnapshot(record: DescriptorRecord) {
  return Number.isSafeInteger(record.fields.citations) && (record.fields.citations ?? -1) >= 0 && snapshotTime(record.asOf) !== undefined;
}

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
  const versionsBySource = groupBy(state.versions, v => v.sourceId);
  const authorshipsByVersion = groupBy(state.authorships, a => a.sourceVersionId);
  const edgesByVersion = groupBy(state.edges, e => e.citingVersionId);
  const forms = new Map(groupKeywordLabels(state.keywordLabels).flatMap(group => group.labelIds.map(id => [id, group.normalForm] as const)));
  const decisions = affiliationDecisionsByText(state);
  return state.sources.map(source => {
    const versions = versionsBySource.get(source.id) ?? [];
    const earliest = versions.filter(v => normalizeYear(v.issued ?? "") !== undefined)
      .sort((a, b) => compare(a.issued?.trim() ?? "", b.issued?.trim() ?? "") || compare(a.id, b.id))[0];
    const year = normalizeYear(earliest?.issued ?? "");
    const authorships = versions.flatMap(v => authorshipsByVersion.get(v.id) ?? []);
    const affiliations = authorships.flatMap(a => (a.affiliations ?? []).map(affiliation => {
      const decision = affiliation.ror === undefined ? decisions.get(affiliationKey(affiliation.text)) : undefined;
      return { institution: affiliation.ror ?? decision?.ror ?? affiliation.text, country: affiliation.country ?? decision?.country };
    }));
    return {
      sourceId: source.id, title: source.title, workKind: source.workKind ?? "unknown" as const,
      ...(year === undefined ? {} : { year }),
      venues: unique(versions.flatMap(v => v.container === undefined ? [] : [v.container])),
      authorIds: unique(authorships.map(a => a.authorId)),
      institutions: unique(affiliations.map(a => a.institution)),
      countries: unique(affiliations.flatMap(a => a.country === undefined ? [] : [a.country])),
      keywords: unique(source.keywordLabels.flatMap(id => forms.has(id) ? [forms.get(id)!] : [])),
      collectionIds: unique(source.collectionIds), versions: versions.length, authorships: authorships.length,
      references: unique(versions.flatMap(v => (edgesByVersion.get(v.id) ?? []).map(e => e.citedSourceId))).length,
    };
  });
}

/** Restrict dependents by citing source, NOT cited endpoint: external targets still affect weights. */
export function selectDashboard(state: CatalogState, options: DashboardSelection = {}): CatalogState {
  const selected = new Set(selectedFacts(state, options).map(w => w.sourceId));
  const sources = state.sources.filter(s => selected.has(s.id));
  const versions = state.versions.filter(v => selected.has(v.sourceId));
  const versionIds = new Set(versions.map(v => v.id));
  const authorships = state.authorships.filter(a => versionIds.has(a.sourceVersionId));
  const authorIds = new Set(authorships.map(a => a.authorId));
  const keywordIds = new Set(sources.flatMap(s => s.keywordLabels));
  const edges = state.edges.filter(e => versionIds.has(e.citingVersionId));
  const descriptors = (state.descriptors ?? []).filter(d => selected.has(d.sourceId));
  const assets = state.assets.filter(a => versionIds.has(a.sourceVersionId));
  const importIds = new Set([...sources, ...versions, ...authorships, ...edges, ...descriptors, ...assets].map(r => r.provenance.importId));
  return {
    ...state, sources, versions, authorships, edges, descriptors, assets,
    authors: state.authors.filter(a => authorIds.has(a.id)),
    keywordLabels: state.keywordLabels.filter(k => keywordIds.has(k.id)),
    concepts: [], // Dashboard keywords are metadata normal forms, never project concepts.
    imports: state.imports.filter(i => importIds.has(i.id)),
    mentions: state.mentions.filter(m => m.citingVersionId !== undefined && versionIds.has(m.citingVersionId)),
    pending: [], identityEvents: [],
    acquisitions: (state.acquisitions ?? []).filter(a => selected.has(a.sourceId)),
  };
}
function selectedFacts(state: CatalogState, options: DashboardSelection) {
  return facts(state).filter(w =>
    (options.collectionId === undefined || w.collectionIds.includes(options.collectionId)) &&
    (options.workKind === undefined || w.workKind === options.workKind) &&
    (options.yearFrom === undefined || (w.year !== undefined && w.year >= options.yearFrom)) &&
    (options.yearTo === undefined || (w.year !== undefined && w.year <= options.yearTo)));
}
function snapshots(state: CatalogState, provider: string | null) {
  const latest = new Map<string, DescriptorRecord>();
  for (const d of state.descriptors ?? []) {
    if (d.provider !== provider || !validSnapshot(d)) continue;
    const prior = latest.get(d.sourceId);
    if (prior === undefined || snapshotTime(d.asOf)! > snapshotTime(prior.asOf)! ||
      (snapshotTime(d.asOf) === snapshotTime(prior.asOf) && compare(d.id, prior.id) > 0)) latest.set(d.sourceId, d);
  }
  return latest;
}
function choices(state: CatalogState) {
  const works = facts(state);
  const ids = new Set(state.sources.map(s => s.id));
  return {
    collections: unique(works.flatMap(w => w.collectionIds)),
    years: [...new Set(works.flatMap(w => w.year === undefined ? [] : [w.year]))].sort((a, b) => a - b),
    workKinds: unique(works.map(w => w.workKind)),
    providers: unique((state.descriptors ?? []).filter(d => ids.has(d.sourceId) && validSnapshot(d)).map(d => d.provider)),
  };
}
function table(keys: readonly (readonly string[])[], note: string, unknown?: string): BibliometricTable {
  const counts = new Map<string, number>();
  for (const list of keys) for (const key of new Set(list)) counts.set(key, (counts.get(key) ?? 0) + 1);
  const counted = keys.filter(list => list.length > 0 && (unknown === undefined || !list.includes(unknown))).length;
  return {
    rows: [...counts].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || compare(a.key, b.key)),
    counted, missing: keys.length - counted, note,
  };
}

/** Pure read-only dashboard. Rankings are top 100; work-level year/type/venue distributions are complete. */
export function dashboard(state: CatalogState, options: DashboardSelection = {}) {
  const available = choices(state);
  const selected = selectDashboard(state, options);
  const works = facts(selected);
  const metrics = bibliometrics(selected, { top: ROW_LIMIT });
  const provider = options.provider ?? available.providers[0] ?? null;
  const latest = snapshots(selected, provider);
  const cited = works.flatMap(w => {
    const d = latest.get(w.sourceId);
    return d === undefined ? [] : [{ sourceId: w.sourceId, title: w.title, count: d.fields.citations!, asOf: d.asOf, descriptorId: d.id }];
  }).sort((a, b) => b.count - a.count || compare(a.sourceId, b.sourceId));
  const dates = cited.map(r => r.asOf).sort((a, b) => snapshotTime(a)! - snapshotTime(b)! || compare(a, b));
  const dated = works.flatMap(w => w.year === undefined ? [] : [w.year]).sort((a, b) => a - b);
  const byYear = table(works.map(w => w.year === undefined ? [] : [String(w.year)]), metrics.byYear.note);
  const byKind = table(works.map(w => [w.workKind]), "Once per source; unknown kind is explicit and included in rows, missing from kind coverage.", "unknown");
  const byVenue = table(works.map(w => w.venues), "Count once per unique container per source across all versions; rows overlap. Missing denominator: selected sources without any declared container.");
  const coverage = [
    ["year", byYear.counted], ["kind", byKind.counted], ["venue", byVenue.counted],
    ["keywords", metrics.byKeyword.counted], ["references", works.filter(w => w.references > 0).length], ["citations", cited.length],
  ].map(([key, count]) => ({ key: key as string, counted: count as number, missing: works.length - (count as number), denominator: works.length }));
  return {
    selectedWorks: works.length, period: dated.length === 0 ? null : { from: dated[0]!, to: dated[dated.length - 1]! },
    representedAuthors: new Set(works.flatMap(w => w.authorIds)).size,
    authorships: selected.authorships.length, distinctVenues: new Set(works.flatMap(w => w.venues)).size,
    undatedExcluded: options.yearFrom === undefined && options.yearTo === undefined ? 0 : selectedFacts(state, { ...options, yearFrom: undefined, yearTo: undefined }).filter(w => w.year === undefined).length,
    choices: available, rankingLimit: ROW_LIMIT,
    byYear: { ...byYear, rows: [...byYear.rows].sort((a, b) => Number(a.key) - Number(b.key)) },
    byKind, byVenue, byAuthor: metrics.byAuthor, byInstitution: metrics.byInstitution,
    byCountry: metrics.byCountry, byKeyword: metrics.byKeyword,
    citations: {
      provider, counted: cited.length, missing: works.length - cited.length,
      dateRange: dates.length === 0 ? null : { from: dates[0]!, to: dates[dates.length - 1]! },
      rows: cited.slice(0, ROW_LIMIT), truncated: cited.length > ROW_LIMIT,
      distribution: ["0", "1–9", "10–49", "50–99", "100+"].map((key, i) => ({ key, count: cited.filter(r => r.count >= [0, 1, 10, 50, 100][i]! && r.count < [1, 10, 50, 100, Infinity][i]!).length })),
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
  const matches = facts(selected).filter(w => {
    if (options.dimension === undefined) return true;
    const fields: Record<NonNullable<DashboardWorkQuery["dimension"]>, readonly string[]> = { venue: w.venues, author: w.authorIds, institution: w.institutions, country: w.countries, keyword: w.keywords, kind: [w.workKind] };
    return fields[options.dimension].includes(options.key ?? "");
  }).sort((a, b) => compare(a.sourceId, b.sourceId));
  const offset = Math.max(0, Math.floor(options.offset ?? 0));
  const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 100)));
  const rows = matches.slice(offset, offset + limit).map(w => {
    const d = latest.get(w.sourceId);
    return { ...w, citation: d === undefined ? null : { provider: d.provider, count: d.fields.citations!, asOf: d.asOf, descriptorId: d.id } };
  });
  return { total: matches.length, offset, limit, nextOffset: offset + rows.length < matches.length ? offset + rows.length : null, rows };
}

/** Delegate ALL graph accumulation/weighting/coverage to the existing builders. */
export function dashboardNetwork(state: CatalogState, options: DashboardNetworkQuery) {
  const selected = selectDashboard(state, options);
  const common = {
    ...(options.counting === undefined ? {} : { counting: options.counting }),
    ...(options.minOccurrences === undefined ? {} : { minOccurrences: options.minOccurrences }),
    ...(options.minLinkStrength === undefined ? {} : { minLinkStrength: options.minLinkStrength }),
  };
  const network = options.kind === "coauthorship"
    ? buildCoauthorship(selected, { ...common, ...(options.entity === undefined ? {} : { entity: options.entity as "author" | "organisation" | "country" }) })
    : options.kind === "keyword-cooccurrence" ? buildKeywordCooccurrence(selected, { ...common, expansion: "normal-form" })
    : ({ citation: buildCitation, cocitation: buildCocitation, "bibliographic-coupling": buildBibliographicCoupling })[options.kind](selected, { ...common, ...(options.entity === undefined ? {} : { entity: options.entity as "document" | "source" | "author" }) });
  const items = [...network.items].sort((a, b) => b.weight - a.weight || compare(a.id, b.id)).slice(0, options.displayLimit ?? 20);
  const ids = new Set(items.map(n => n.id));
  const links = network.links.filter(l => ids.has(l.source) && ids.has(l.target));
  return { network, visualization: { items, links, omittedItems: network.items.length - items.length, omittedLinks: network.links.length - links.length } };
}
