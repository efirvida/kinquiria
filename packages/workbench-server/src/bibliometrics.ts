/** Read-only dashboard protocol and validation. Catalog access is injected by the confined library service. */
import type { CatalogState, dashboard, dashboardNetwork, dashboardWorks, selectDashboard, qualifyRef } from "@gentle-science/library";
import { InvalidParams, MethodError } from "./errors.js";
import { array, bool, int, lit, nonEmpty, nullable, num, object, oneOf, record, str, validate, type Infer, type Schema } from "./schema.js";

const bounded = (min: number, max: number, integer = true): Schema<number> => ({
  check(value, path, problems) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isSafeInteger(value)))
      problems.push(`${path}: expected ${integer ? "an integer" : "a number"} from ${min} to ${max}`);
  },
});
const identifier = (pattern: RegExp, description: string): Schema<string> => ({
  check(value, path, problems) {
    if (typeof value !== "string" || !pattern.test(value)) problems.push(`${path}: expected ${description}`);
  },
});
const libraryId = identifier(/^[a-z0-9][a-z0-9-]{0,62}$/, "a library id (1 to 63 lowercase letters, digits or hyphens)");
const collectionId = identifier(/^[A-Za-z][A-Za-z0-9]*-[0-9]{4,20}$/, "a collection record id");
const provider: Schema<string> = {
  check(value, path, problems) {
    if (typeof value !== "string" || value.length < 1 || value.length > 100 || value !== value.trim() || /[\x00-\x1f\x7f]/.test(value))
      problems.push(`${path}: expected a provider id (1 to 100 printable characters, without surrounding whitespace)`);
  },
};
const workKind = oneOf(["article", "preprint", "book", "chapter", "dataset", "software", "other", "unknown"]);
const selection = { collectionId, yearFrom: bounded(0, 9999), yearTo: bounded(0, 9999), workKind, provider };
const countRow = object({ key: str(), count: int() }, { label: str() });
const table = object({ rows: array(countRow), counted: int(), missing: int(), note: str() });
const dateRange = nullable(object({ from: str(), to: str() }));
const cited = object({ sourceId: str(), qualifiedRef: nonEmpty(), title: str(), count: int(), asOf: str(), descriptorId: str() });
const citation = nullable(object({ provider: str(), count: int(), asOf: str(), descriptorId: str() }));
const item = object({ id: str(), label: str(), weight: num() }, { cluster: int(), x: num(), y: num() });
const link = object({ source: str(), target: str(), weight: num() });
const networkKind = oneOf(["coauthorship", "keyword-cooccurrence", "citation", "cocitation", "bibliographic-coupling"]);
const counting = oneOf(["full", "fractional"]);
const network = object({
  kind: networkKind, entity: str(), counting,
  thresholds: object({ minOccurrences: num(), minLinkStrength: num() }),
  items: array(item), links: array(link), description: str(),
  coverage: object({ denominator: int(), counted: int(), missing: int(), reasons: record(int()), sourcesWithoutReferences: int(), unresolvedAffiliations: int(), incompleteProviders: array(str()), providerCompleteness: lit("unknown"), droppedItems: int(), droppedLinks: int() }),
}, { expansion: oneOf(["none", "normal-form", "concepts"]) });
const summaryParams = object({ libraryId }, selection);
const worksParams = object({ libraryId }, {
  ...selection, dimension: oneOf(["venue", "author", "institution", "country", "keyword", "kind"]),
  key: identifier(/^[^\x00-\x1f\x7f]{1,2000}$/, "a ranking key of 1 to 2000 printable characters"),
  offset: bounded(0, 1_000_000), limit: bounded(1, 500),
});
const networkParams = object({ libraryId, kind: networkKind }, {
  ...selection, entity: oneOf(["author", "organisation", "country", "document", "source"]), counting,
  minOccurrences: bounded(0, 1_000_000, false), minLinkStrength: bounded(0, 1_000_000, false), displayLimit: bounded(1, 200),
});
/** Cross-field checks run both at the transport and on direct service calls, before catalog access. */
function checked<T extends { readonly yearFrom?: number; readonly yearTo?: number }>(schema: Schema<T>, extra?: (value: T) => string | undefined): Schema<T> {
  return { check(value, path, problems) {
    schema.check(value, path, problems);
    if (problems.length) return;
    const params = value as T;
    if (params.yearFrom !== undefined && params.yearTo !== undefined && params.yearFrom > params.yearTo)
      problems.push(`${path}.yearFrom: must not exceed yearTo`);
    const problem = extra?.(params);
    if (problem) problems.push(`${path}.${problem}`);
  } };
}
export const BIBLIOMETRIC_METHODS = {
  "library.bibliometrics": {
    params: checked(summaryParams),
    result: object({
      libraryId: str(), invalidRecords: int(), selectedWorks: int(), period: nullable(object({ from: int(), to: int() })),
      representedAuthors: int(), authorships: int(), distinctVenues: int(), undatedExcluded: int(), rankingLimit: int(),
      choices: object({ collections: array(str()), years: array(int()), workKinds: array(str()), providers: array(str()) }),
      byYear: table, byKind: table, byVenue: table, byAuthor: table, byInstitution: table, byCountry: table, byKeyword: table,
      citations: object({ provider: nullable(str()), counted: int(), missing: int(), dateRange, rows: array(cited), truncated: bool(), distribution: array(countRow), note: str() }),
      coverage: array(object({ key: str(), counted: int(), missing: int(), denominator: int() })),
    }),
  },
  "library.bibliometrics.works": {
    params: checked(worksParams, p => (p.dimension === undefined) !== (p.key === undefined) ? "dimension: dimension and key must be supplied together" : undefined),
    result: object({
      libraryId: str(), invalidRecords: int(), total: int(), offset: int(), limit: int(), nextOffset: nullable(int()),
      rows: array(object({
        sourceId: str(), qualifiedRef: str(), title: str(), workKind: str(), venues: array(str()), authorIds: array(str()),
        institutions: array(str()), countries: array(str()), keywords: array(str()), collectionIds: array(str()),
        versions: int(), authorships: int(), references: int(), citation,
      }, { year: int() })),
    }),
  },
  "library.network": {
    params: checked(networkParams, p => {
      if (p.entity === undefined) return;
      const allowed = p.kind === "coauthorship" ? ["author", "organisation", "country"] : p.kind === "keyword-cooccurrence" ? [] : ["document", "source", "author"];
      return allowed.includes(p.entity) ? undefined : "entity: not applicable to this network kind";
    }),
    result: object({ libraryId: str(), invalidRecords: int(), network, visualization: object({ items: array(item), links: array(link), omittedItems: int(), omittedLinks: int() }) }),
  },
} as const;

type Read = (libraryId: string) => { readonly state: CatalogState; readonly invalidRecords: number };
function params<T>(schema: Schema<T>, value: T) {
  const problems = validate(schema, value, "params");
  if (problems.length) throw new InvalidParams(problems.join("; "));
}
function boundedResponse<T>(value: T): T {
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > 8 * 1024 * 1024)
    throw new MethodError("rejected", "the result is too large; narrow the selection or request a smaller page");
  return value;
}
export function createBibliometricsService(read: Read, compute: {
  readonly dashboard: typeof dashboard;
  readonly dashboardWorks: typeof dashboardWorks;
  readonly dashboardNetwork: typeof dashboardNetwork;
  readonly selectDashboard: typeof selectDashboard;
  readonly qualifyRef: typeof qualifyRef;
}) {
  const open = (id: string) => {
    const opened = read(id);
    if (opened.state.sources.length > 50_000 || opened.state.versions.length > 250_000 || opened.state.authorships.length > 1_000_000 || opened.state.edges.length > 1_000_000)
      throw new MethodError("rejected", "the library is too large for an interactive dashboard");
    return opened;
  };
  return {
    bibliometrics(p: Infer<typeof summaryParams>) {
      params(BIBLIOMETRIC_METHODS["library.bibliometrics"].params, p);
      const { state, invalidRecords } = open(p.libraryId);
      const result = compute.dashboard(state, p);
      return boundedResponse({ ...result, libraryId: p.libraryId, invalidRecords,
        byVenue: { ...result.byVenue, rows: result.byVenue.rows.slice(0, result.rankingLimit), note: `${result.byVenue.note} Top ${result.rankingLimit} rows; coverage is untruncated.` },
        citations: { ...result.citations, rows: result.citations.rows.map(r => ({ ...r, qualifiedRef: compute.qualifyRef(p.libraryId, r.sourceId) })) },
      });
    },
    works(p: Infer<typeof worksParams>) {
      params(BIBLIOMETRIC_METHODS["library.bibliometrics.works"].params, p);
      const { state, invalidRecords } = open(p.libraryId);
      const result = compute.dashboardWorks(state, p);
      return boundedResponse({ ...result, libraryId: p.libraryId, invalidRecords, rows: result.rows.map(r => ({ ...r, qualifiedRef: compute.qualifyRef(p.libraryId, r.sourceId) })) });
    },
    network(p: Infer<typeof networkParams>) {
      params(BIBLIOMETRIC_METHODS["library.network"].params, p);
      const { state, invalidRecords } = open(p.libraryId);
      if (compute.selectDashboard(state, p).sources.length > 1000)
        throw new MethodError("rejected", "network selection exceeds 1000 works; narrow the selection");
      return boundedResponse({ ...compute.dashboardNetwork(state, p), libraryId: p.libraryId, invalidRecords });
    },
  };
}
