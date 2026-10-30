/** Read-only dashboard protocol and validation. Catalog access is injected by the confined library service. */
import type {
  CatalogState,
  dashboard,
  dashboardNetwork,
  dashboardWorks,
  qualifyRef,
  selectDashboard,
} from "@kinquiria/library";
import { mergeProjectCatalogs } from "@kinquiria/library";
import { InvalidParams, MethodError } from "./errors.js";
import {
  anything,
  array,
  bool,
  type Infer,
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
  validate,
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
const cited = object({
  sourceId: str(),
  qualifiedRef: nonEmpty(),
  title: str(),
  count: int(),
  asOf: str(),
  descriptorId: str(),
});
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
    dimension: oneOf(["venue", "author", "institution", "country", "keyword", "kind"]),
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
    dimension: oneOf(["venue", "author", "institution", "country", "keyword", "kind"]),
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
  { libraryId: str(), duplicateSources: array(projectDuplicate) },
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
  { cluster: int(), x: num(), y: num(), libraryId: str(), sourceId: str(), qualifiedRef: str() },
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
    params: checked(projectNetworkParams, (p) => {
      const allowed =
        p.kind === "coauthorship"
          ? ["author", "organisation", "country"]
          : p.kind === "keyword-cooccurrence"
            ? []
            : ["document", "source", "author"];
      if (p.entity !== undefined && !allowed.includes(p.entity))
        return "entity: not applicable to this network kind";
    }),
    result: projectNetworkResult,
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
    params: checked(networkParams, (p) => {
      if (p.entity === undefined) return;
      const allowed =
        p.kind === "coauthorship"
          ? ["author", "organisation", "country"]
          : p.kind === "keyword-cooccurrence"
            ? []
            : ["document", "source", "author"];
      return allowed.includes(p.entity) ? undefined : "entity: not applicable to this network kind";
    }),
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

type Read = (libraryId: string) => {
  readonly state: CatalogState;
  readonly invalidRecords: number;
};
type ProjectRead = () => readonly {
  readonly libraryId: string;
  readonly read: () => { readonly state: CatalogState; readonly invalidRecords: number };
}[];
function params<T>(schema: Schema<T>, value: T) {
  const problems = validate(schema, value, "params");
  if (problems.length) throw new InvalidParams(problems.join("; "));
}
function boundedResponse<T>(value: T): T {
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > 8 * 1024 * 1024)
    throw new MethodError(
      "rejected",
      "the result is too large; narrow the selection or request a smaller page",
    );
  return value;
}
export function createBibliometricsService(
  read: Read,
  compute: {
    readonly dashboard: typeof dashboard;
    readonly dashboardWorks: typeof dashboardWorks;
    readonly dashboardNetwork: typeof dashboardNetwork;
    readonly selectDashboard: typeof selectDashboard;
    readonly qualifyRef: typeof qualifyRef;
  },
  projectRead?: ProjectRead,
) {
  const open = (id: string) => {
    const opened = read(id);
    if (
      opened.state.sources.length > 50_000 ||
      opened.state.versions.length > 250_000 ||
      opened.state.authorships.length > 1_000_000 ||
      opened.state.edges.length > 1_000_000
    )
      throw new MethodError("rejected", "the library is too large for an interactive dashboard");
    return opened;
  };
  const project = (selection: Record<string, unknown>) => {
    const entries = (projectRead?.() ?? []).map((entry) => {
      try {
        return { entry, opened: entry.read() };
      } catch {
        return { entry, error: "Library is unavailable or could not be read." };
      }
    });
    const usableEntries = entries.flatMap((item) =>
      "opened" in item
        ? [
            {
              libraryId: item.entry.libraryId,
              state: item.opened.state,
              invalidRecords: item.opened.invalidRecords,
            },
          ]
        : [],
    );
    const aggregateSize = usableEntries.reduce(
      (size, entry) => ({
        sources: size.sources + entry.state.sources.length,
        versions: size.versions + entry.state.versions.length,
        authorships: size.authorships + entry.state.authorships.length,
        edges: size.edges + entry.state.edges.length,
      }),
      { sources: 0, versions: 0, authorships: 0, edges: 0 },
    );
    if (
      aggregateSize.sources > 50_000 ||
      aggregateSize.versions > 250_000 ||
      aggregateSize.authorships > 1_000_000 ||
      aggregateSize.edges > 1_000_000
    )
      throw new MethodError("rejected", "the project is too large for an interactive dashboard");
    const merged = mergeProjectCatalogs(usableEntries);
    const sourceOwners = new Map(
      merged.sources.map((x) => [x.mergedId, { libraryId: x.libraryId, sourceId: x.sourceId }]),
    );
    const duplicateOwners = new Map(
      merged.duplicates.map((item) => [`${item.libraryId}::${item.sourceId}`, item]),
    );
    const duplicatesByWinner = new Map<string, (typeof merged.duplicates)[number][]>();
    for (const duplicate of merged.duplicates) {
      const key = `${duplicate.winnerLibraryId}::${duplicate.winnerSourceId}`;
      const values = duplicatesByWinner.get(key) ?? [];
      values.push(duplicate);
      duplicatesByWinner.set(key, values);
    }
    const omitted = entries.flatMap((item) =>
      "error" in item ? [{ libraryId: item.entry.libraryId, reason: item.error }] : [],
    );
    const opts = { ...selection } as Infer<typeof summaryParams>;
    return {
      merged,
      sourceOwners,
      duplicateOwners,
      duplicatesByWinner,
      omitted,
      opts,
      entries: usableEntries,
    };
  };
  const projectDuplicates = (mergedId: string, ctx: ReturnType<typeof project>) =>
    (ctx.duplicatesByWinner.get(mergedId) ?? []).map((duplicate) => ({
      libraryId: duplicate.libraryId,
      sourceId: duplicate.sourceId,
      qualifiedRef: compute.qualifyRef(duplicate.libraryId, duplicate.sourceId),
      winnerLibraryId: duplicate.winnerLibraryId,
      winnerSourceId: duplicate.winnerSourceId,
      winnerQualifiedRef: compute.qualifyRef(duplicate.winnerLibraryId, duplicate.winnerSourceId),
    }));
  const projectAttributions = (ctx: ReturnType<typeof project>, nodeIds: ReadonlySet<string>) => [
    ...[...ctx.sourceOwners.entries()]
      .filter(([mergedId]) => nodeIds.has(mergedId))
      .map(([mergedId, owner]) => ({
        kind: "winner" as const,
        mergedId,
        ...owner,
        qualifiedRef: compute.qualifyRef(owner.libraryId, owner.sourceId),
      })),
    ...[...nodeIds].flatMap((mergedId) =>
      projectDuplicates(mergedId, ctx).map((duplicate) => ({
        kind: "duplicate" as const,
        ...duplicate,
      })),
    ),
  ];
  const mapProjectSource = (id: string, ctx: ReturnType<typeof project>) => {
    const winner = ctx.sourceOwners.get(id);
    if (winner)
      return { ...winner, qualifiedRef: compute.qualifyRef(winner.libraryId, winner.sourceId) };
    const duplicate = ctx.duplicateOwners.get(id);
    if (duplicate)
      return {
        libraryId: duplicate.winnerLibraryId,
        sourceId: duplicate.winnerSourceId,
        qualifiedRef: compute.qualifyRef(duplicate.winnerLibraryId, duplicate.winnerSourceId),
      };
    const separator = id.indexOf("::");
    if (separator > 0) {
      const libraryId = id.slice(0, separator),
        sourceId = id.slice(separator + 2);
      if (ctx.entries.some((entry) => entry.libraryId === libraryId))
        return { libraryId, sourceId, qualifiedRef: compute.qualifyRef(libraryId, sourceId) };
    }
    return { libraryId: "", sourceId: id, qualifiedRef: id };
  };
  return {
    projectSummary(raw: Infer<typeof projectSelection>) {
      params(BIBLIOMETRIC_METHODS["project.bibliometrics"].params, raw);
      const ctx = project(raw);
      const result = compute.dashboard(ctx.merged.state, ctx.opts);
      return boundedResponse({
        ...result,
        invalidRecords: ctx.entries.reduce((total, entry) => total + entry.invalidRecords, 0),
        selectionStatus: ctx.omitted.length ? "incomplete" : "complete",
        libraries: ctx.entries.map((x) => ({
          libraryId: x.libraryId,
          invalidRecords: x.invalidRecords,
        })),
        omittedLibraries: ctx.omitted,
        byProjectOrder: ctx.entries.map((x) => x.libraryId),
        citations: {
          ...result.citations,
          rows: result.citations.rows.map((row) => ({
            ...row,
            ...mapProjectSource(row.sourceId, ctx),
            duplicateSources: projectDuplicates(row.sourceId, ctx),
          })),
        },
      });
    },
    projectWorks(raw: Infer<typeof projectWorkParams>) {
      params(BIBLIOMETRIC_METHODS["project.bibliometrics.works"].params, raw);
      const ctx = project(raw);
      const result = compute.dashboardWorks(ctx.merged.state, ctx.opts);
      return boundedResponse({
        ...result,
        selectionStatus: ctx.omitted.length ? "incomplete" : "complete",
        libraries: ctx.entries.map((x) => ({ libraryId: x.libraryId })),
        omittedLibraries: ctx.omitted,
        rows: result.rows.map((row) => ({
          ...row,
          ...mapProjectSource(row.sourceId, ctx),
          duplicateSources: projectDuplicates(row.sourceId, ctx),
        })),
      });
    },
    projectNetwork(raw: Infer<typeof projectNetworkParams>) {
      params(BIBLIOMETRIC_METHODS["project.network"].params, raw);
      const ctx = project(raw);
      if (compute.selectDashboard(ctx.merged.state, ctx.opts).sources.length > 1000)
        throw new MethodError(
          "rejected",
          "network selection exceeds 1000 works; narrow the selection",
        );
      const result = compute.dashboardNetwork(ctx.merged.state, { ...ctx.opts, kind: raw.kind });
      const sourceAttribution = (item: (typeof result.network.items)[number]) =>
        item.id.includes("::S-") ? mapProjectSource(item.id, ctx) : {};
      const documentNodes = result.network.items.map((item) => ({
        ...item,
        ...sourceAttribution(item),
      }));
      const displayNodes = result.visualization.items.map((item) => ({
        ...item,
        ...sourceAttribution(item),
      }));
      const invalidRecords = ctx.entries.reduce((total, entry) => total + entry.invalidRecords, 0);
      return boundedResponse({
        ...result,
        invalidRecords,
        selectionStatus: ctx.omitted.length ? "incomplete" : "complete",
        libraries: ctx.entries.map((x) => ({ libraryId: x.libraryId })),
        omittedLibraries: ctx.omitted,
        network: { ...result.network, items: documentNodes },
        visualization: { ...result.visualization, items: displayNodes },
        attribution: projectAttributions(ctx, new Set(result.network.items.map((item) => item.id))),
      });
    },
    bibliometrics(p: Infer<typeof summaryParams>) {
      params(BIBLIOMETRIC_METHODS["library.bibliometrics"].params, p);
      const { state, invalidRecords } = open(p.libraryId);
      const result = compute.dashboard(state, p);
      return boundedResponse({
        ...result,
        libraryId: p.libraryId,
        invalidRecords,
        byVenue: {
          ...result.byVenue,
          rows: result.byVenue.rows.slice(0, result.rankingLimit),
          note: `${result.byVenue.note} Top ${result.rankingLimit} rows; coverage is untruncated.`,
        },
        citations: {
          ...result.citations,
          rows: result.citations.rows.map((r) => ({
            ...r,
            qualifiedRef: compute.qualifyRef(p.libraryId, r.sourceId),
          })),
        },
      });
    },
    works(p: Infer<typeof worksParams>) {
      params(BIBLIOMETRIC_METHODS["library.bibliometrics.works"].params, p);
      const { state, invalidRecords } = open(p.libraryId);
      const result = compute.dashboardWorks(state, p);
      return boundedResponse({
        ...result,
        libraryId: p.libraryId,
        invalidRecords,
        rows: result.rows.map((r) => ({
          ...r,
          qualifiedRef: compute.qualifyRef(p.libraryId, r.sourceId),
        })),
      });
    },
    network(p: Infer<typeof networkParams>) {
      params(BIBLIOMETRIC_METHODS["library.network"].params, p);
      const { state, invalidRecords } = open(p.libraryId);
      if (compute.selectDashboard(state, p).sources.length > 1000)
        throw new MethodError(
          "rejected",
          "network selection exceeds 1000 works; narrow the selection",
        );
      return boundedResponse({
        ...compute.dashboardNetwork(state, p),
        libraryId: p.libraryId,
        invalidRecords,
      });
    },
  };
}
