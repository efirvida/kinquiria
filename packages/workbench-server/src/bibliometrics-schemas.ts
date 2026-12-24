/** Browser-safe dashboard protocol schemas; runtime catalog services live separately. */
import {
  array,
  bool,
  int,
  lit,
  nonEmpty,
  nullable,
  num,
  object,
  oneOf,
  record,
  type Schema,
  str,
} from "./schema.js";

const bounded = (min: number, max: number, integer = true): Schema<number> => ({
  check(value, path, problems) {
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < min ||
      value > max ||
      (integer && !Number.isSafeInteger(value))
    )
      problems.push(
        `${path}: expected ${integer ? "an integer" : "a number"} from ${min} to ${max}`,
      );
  },
});
const identifier = (pattern: RegExp, description: string): Schema<string> => ({
  check(value, path, problems) {
    if (typeof value !== "string" || !pattern.test(value))
      problems.push(`${path}: expected ${description}`);
  },
});
const libraryId = identifier(
  /^[a-z0-9][a-z0-9-]{0,62}$/,
  "a library id (1 to 63 lowercase letters, digits or hyphens)",
);
const collectionId = identifier(/^[A-Za-z][A-Za-z0-9]*-[0-9]{4,20}$/, "a collection record id");
const provider: Schema<string> = {
  check(value, path, problems) {
    if (
      typeof value !== "string" ||
      value.length < 1 ||
      value.length > 100 ||
      value !== value.trim() ||
      // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the purpose
      /[\x00-\x1f\x7f]/.test(value)
    )
      problems.push(
        `${path}: expected a provider id (1 to 100 printable characters, without surrounding whitespace)`,
      );
  },
};
const workKind = oneOf([
  "article",
  "preprint",
  "book",
  "chapter",
  "dataset",
  "software",
  "other",
  "unknown",
]);
const selection = {
  collectionId,
  yearFrom: bounded(0, 9999),
  yearTo: bounded(0, 9999),
  workKind,
  provider,
};
const countRow = object({ key: str(), count: int() }, { label: str() });
const table = object({ rows: array(countRow), counted: int(), missing: int(), note: str() });
const dateRange = nullable(object({ from: str(), to: str() }));
const cited = object(
  {
    sourceId: str(),
    qualifiedRef: nonEmpty(),
    title: str(),
    count: int(),
    asOf: str(),
    descriptorId: str(),
  },
  { year: int() },
);
const citation = nullable(
  object({ provider: str(), count: int(), asOf: str(), descriptorId: str() }),
);
const item = object(
  { id: str(), label: str(), weight: num() },
  { cluster: int(), x: num(), y: num() },
);
const link = object({ source: str(), target: str(), weight: num() });
const networkKind = oneOf([
  "coauthorship",
  "keyword-cooccurrence",
  "term-cooccurrence",
  "citation",
  "cocitation",
  "bibliographic-coupling",
]);
const counting = oneOf(["full", "fractional"]);
const network = object(
  {
    kind: networkKind,
    entity: str(),
    counting,
    thresholds: object({ minOccurrences: num(), minLinkStrength: num() }),
    items: array(item),
    links: array(link),
    description: str(),
    coverage: object({
      denominator: int(),
      counted: int(),
      missing: int(),
      reasons: record(int()),
      sourcesWithoutReferences: int(),
      unresolvedAffiliations: int(),
      incompleteProviders: array(str()),
      providerCompleteness: lit("unknown"),
      droppedItems: int(),
      droppedLinks: int(),
    }),
  },
  { expansion: oneOf(["none", "normal-form", "concepts"]) },
);
const summaryParams = object({ libraryId }, selection);
const worksParams = object(
  { libraryId },
  {
    ...selection,
    dimension: oneOf(["venue", "author", "institution", "country", "keyword", "term", "kind"]),
    key: identifier(
      // biome-ignore lint/suspicious/noControlCharactersInRegex: excluding control characters is the purpose
      /^[^\x00-\x1f\x7f]{1,2000}$/,
      "a ranking key of 1 to 2000 printable characters",
    ),
    offset: bounded(0, 1_000_000),
    limit: bounded(1, 500),
  },
);
const networkParams = object(
  { libraryId, kind: networkKind },
  {
    ...selection,
    entity: oneOf(["author", "organisation", "country", "document", "source"]),
    counting,
    minOccurrences: bounded(0, 1_000_000, false),
    minLinkStrength: bounded(0, 1_000_000, false),
    displayLimit: bounded(1, 200),
  },
);
/** Cross-field checks run both at the transport and on direct service calls, before catalog access. */
function checked<T extends { readonly yearFrom?: number; readonly yearTo?: number }>(
  schema: Schema<T>,
  extra?: (value: T) => string | undefined,
): Schema<T> {
  return {
    check(value, path, problems) {
      schema.check(value, path, problems);
      if (problems.length) return;
      const params = value as T;
      if (
        params.yearFrom !== undefined &&
        params.yearTo !== undefined &&
        params.yearFrom > params.yearTo
      )
        problems.push(`${path}.yearFrom: must not exceed yearTo`);
      const problem = extra?.(params);
      if (problem) problems.push(`${path}.${problem}`);
    },
  };
}
const qualifiedCollectionId = identifier(
  /^[a-z0-9][a-z0-9-]{0,62}::[A-Za-z][A-Za-z0-9]*-[0-9]{4,20}$/,
  "a library-qualified collection id",
);
const projectSelection = object(
  {},
  {
    collectionId: qualifiedCollectionId,
    yearFrom: bounded(0, 9999),
    yearTo: bounded(0, 9999),
    workKind,
    provider,
  },
);
const projectWorkParams = object(
  {},
  {
    collectionId: qualifiedCollectionId,
    yearFrom: bounded(0, 9999),
    yearTo: bounded(0, 9999),
    workKind,
    provider,
    dimension: oneOf(["venue", "author", "institution", "country", "keyword", "term", "kind"]),
    key: str(),
    offset: bounded(0, 1_000_000),
    limit: bounded(1, 500),
  },
);
const projectNetworkParams = object(
  { kind: networkKind },
  {
    collectionId: qualifiedCollectionId,
    yearFrom: bounded(0, 9999),
    yearTo: bounded(0, 9999),
    workKind,
    provider,
    entity: oneOf(["author", "organisation", "country", "document", "source"]),
    counting,
    minOccurrences: bounded(0, 1_000_000, false),
    minLinkStrength: bounded(0, 1_000_000, false),
    displayLimit: bounded(1, 200),
  },
);
const projectDuplicate = object({
  libraryId: str(),
  sourceId: str(),
  qualifiedRef: str(),
  winnerLibraryId: str(),
  winnerSourceId: str(),
  winnerQualifiedRef: str(),
});
const projectCited = object(
  {
    sourceId: str(),
    qualifiedRef: nonEmpty(),
    title: str(),
    count: int(),
    asOf: str(),
    descriptorId: str(),
  },
  { year: int(), libraryId: str(), duplicateSources: array(projectDuplicate) },
);
const projectAttribution = object(
  { kind: oneOf(["winner", "duplicate"]), libraryId: str(), sourceId: str(), qualifiedRef: str() },
  { mergedId: str(), winnerLibraryId: str(), winnerSourceId: str(), winnerQualifiedRef: str() },
);
const projectSummaryResult = object({
  invalidRecords: int(),
  selectedWorks: int(),
  period: nullable(object({ from: int(), to: int() })),
  representedAuthors: int(),
  authorships: int(),
  distinctVenues: int(),
  undatedExcluded: int(),
  rankingLimit: int(),
  choices: object({
    collections: array(str()),
    years: array(int()),
    workKinds: array(str()),
    providers: array(str()),
  }),
  byYear: table,
  byKind: table,
  byVenue: table,
  byAuthor: table,
  byInstitution: table,
  byCountry: table,
  byKeyword: table,
  citations: object({
    provider: nullable(str()),
    counted: int(),
    missing: int(),
    dateRange,
    rows: array(projectCited),
    truncated: bool(),
    distribution: array(countRow),
    note: str(),
  }),
  coverage: array(object({ key: str(), counted: int(), missing: int(), denominator: int() })),
  selectionStatus: oneOf(["complete", "incomplete"]),
  libraries: array(object({ libraryId: str(), invalidRecords: int() })),
  omittedLibraries: array(object({ libraryId: str(), reason: str() })),
  byProjectOrder: array(str()),
});
const projectWorkRow = object(
  {
    sourceId: str(),
    qualifiedRef: str(),
    libraryId: str(),
    title: str(),
    workKind: str(),
    venues: array(str()),
    authorIds: array(str()),
    institutions: array(str()),
    countries: array(str()),
    keywords: array(str()),
    collectionIds: array(str()),
    versions: int(),
    authorships: int(),
    references: int(),
    citation,
    duplicateSources: array(projectDuplicate),
  },
  { year: int() },
);
const projectWorksResult = object({
  total: int(),
  offset: int(),
  limit: int(),
  nextOffset: nullable(int()),
  selectionStatus: oneOf(["complete", "incomplete"]),
  libraries: array(object({ libraryId: str() })),
  omittedLibraries: array(object({ libraryId: str(), reason: str() })),
  rows: array(projectWorkRow),
});
const projectNetworkItem = object(
  { id: str(), label: str(), weight: num() },
  {
    /** The group its links put it in, from 1, among all the items the limits leave. */
    cluster: int(),
    x: num(),
    y: num(),
    libraryId: str(),
    sourceId: str(),
    qualifiedRef: str(),
    /** Over the works behind the item that state one; only on the items to draw. */
    meanYear: num(),
    meanCitations: num(),
  },
);
const projectNetworkBody = object(
  {
    kind: networkKind,
    entity: str(),
    counting,
    thresholds: object({ minOccurrences: num(), minLinkStrength: num() }),
    items: array(projectNetworkItem),
    links: array(link),
    description: str(),
    coverage: object({
      denominator: int(),
      counted: int(),
      missing: int(),
      reasons: record(int()),
      sourcesWithoutReferences: int(),
      unresolvedAffiliations: int(),
      incompleteProviders: array(str()),
      providerCompleteness: lit("unknown"),
      droppedItems: int(),
      droppedLinks: int(),
    }),
  },
  { expansion: oneOf(["none", "normal-form", "concepts"]) },
);
const projectNetworkResult = object({
  invalidRecords: int(),
  /** How the groups were found: the same network, method and seed give the same groups. */
  clustering: object({ method: str(), seed: int() }),
  network: projectNetworkBody,
  visualization: object({
    items: array(projectNetworkItem),
    links: array(link),
    omittedItems: int(),
    omittedLinks: int(),
  }),
  selectionStatus: oneOf(["complete", "incomplete"]),
  libraries: array(object({ libraryId: str() })),
  omittedLibraries: array(object({ libraryId: str(), reason: str() })),
  attribution: array(projectAttribution),
});
/** What the items of a network can be depends on its kind. */
const networkEntity = (p: { readonly kind: string; readonly entity?: string }) => {
  const allowed =
    p.kind === "coauthorship"
      ? ["author", "organisation", "country"]
      : p.kind === "keyword-cooccurrence" || p.kind === "term-cooccurrence"
        ? []
        : ["document", "source", "author"];
  return p.entity === undefined || allowed.includes(p.entity)
    ? undefined
    : "entity: not applicable to this network kind";
};
export const BIBLIOMETRIC_METHODS = {
  "project.bibliometrics": { params: checked(projectSelection), result: projectSummaryResult },
  "project.bibliometrics.works": {
    params: checked(projectWorkParams, (p) =>
      (p.dimension === undefined) !== (p.key === undefined)
        ? "dimension: dimension and key must be supplied together"
        : undefined,
    ),
    result: projectWorksResult,
  },
  "project.network": {
    params: checked(projectNetworkParams, networkEntity),
    result: projectNetworkResult,
  },
  /** The whole network as a VOSviewer JSON file; its description carries the counting, the limits and the works counted. */
  "project.network.vosviewer": {
    params: checked(projectNetworkParams, networkEntity),
    result: object({ text: nonEmpty() }),
  },
  "library.bibliometrics": {
    params: checked(summaryParams),
    result: object({
      libraryId: str(),
      invalidRecords: int(),
      selectedWorks: int(),
      period: nullable(object({ from: int(), to: int() })),
      representedAuthors: int(),
      authorships: int(),
      distinctVenues: int(),
      undatedExcluded: int(),
      rankingLimit: int(),
      choices: object({
        collections: array(str()),
        years: array(int()),
        workKinds: array(str()),
        providers: array(str()),
      }),
      byYear: table,
      byKind: table,
      byVenue: table,
      byAuthor: table,
      byInstitution: table,
      byCountry: table,
      byKeyword: table,
      citations: object({
        provider: nullable(str()),
        counted: int(),
        missing: int(),
        dateRange,
        rows: array(cited),
        truncated: bool(),
        distribution: array(countRow),
        note: str(),
      }),
      coverage: array(object({ key: str(), counted: int(), missing: int(), denominator: int() })),
    }),
  },
  "library.bibliometrics.works": {
    params: checked(worksParams, (p) =>
      (p.dimension === undefined) !== (p.key === undefined)
        ? "dimension: dimension and key must be supplied together"
        : undefined,
    ),
    result: object({
      libraryId: str(),
      invalidRecords: int(),
      total: int(),
      offset: int(),
      limit: int(),
      nextOffset: nullable(int()),
      rows: array(
        object(
          {
            sourceId: str(),
            qualifiedRef: str(),
            title: str(),
            workKind: str(),
            venues: array(str()),
            authorIds: array(str()),
            institutions: array(str()),
            countries: array(str()),
            keywords: array(str()),
            collectionIds: array(str()),
            versions: int(),
            authorships: int(),
            references: int(),
            citation,
          },
          { year: int() },
        ),
      ),
    }),
  },
  "library.network": {
    params: checked(networkParams, networkEntity),
    result: object({
      libraryId: str(),
      invalidRecords: int(),
      network,
      visualization: object({
        items: array(item),
        links: array(link),
        omittedItems: int(),
        omittedLinks: int(),
      }),
    }),
  },
} as const;
