/** Read-only dashboard protocol and validation. Catalog access is injected by the confined library service. */
import type {
  CatalogState,
  dashboard,
  dashboardNetwork,
  dashboardWorks,
  qualifyRef,
  selectDashboard,
} from "@kinquiria/library";
import {
  exportVOSviewerJSON,
  GROUP_METHOD,
  GROUP_SEED,
  groupByLinks,
  mergeProjectCatalogs,
  termsBySource,
} from "@kinquiria/library";
import { BIBLIOMETRIC_METHODS } from "./bibliometrics-schemas.js";
import { InvalidParams, refusal } from "./errors.js";
import { type Infer, type Schema, validate } from "./schema.js";

export { BIBLIOMETRIC_METHODS } from "./bibliometrics-schemas.js";

type Read = (libraryId: string) => {
  readonly state: CatalogState;
  readonly invalidRecords: number;
};
type ProjectNetworkParams = Infer<(typeof BIBLIOMETRIC_METHODS)["project.network"]["params"]>;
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
    throw refusal(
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
      throw refusal("rejected", "the library is too large for an interactive dashboard");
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
      throw refusal("rejected", "the project is too large for an interactive dashboard");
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
    const opts = { ...selection } as Infer<
      (typeof BIBLIOMETRIC_METHODS)["library.bibliometrics"]["params"]
    >;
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
  const networkOf = (raw: ProjectNetworkParams) => {
    params(BIBLIOMETRIC_METHODS["project.network"].params, raw);
    const ctx = project(raw);
    if (compute.selectDashboard(ctx.merged.state, ctx.opts).sources.length > 1000)
      throw refusal(
        "rejected",
        "A network is drawn from at most 1000 works. Choose a period or a kind in Filters.",
      );
    const result = compute.dashboardNetwork(ctx.merged.state, { ...ctx.opts, kind: raw.kind });
    const groups = groupByLinks(
      result.network.items.map((item) => item.id),
      result.network.links,
    );
    const inGroup = <T extends { readonly id: string }>(item: T) => ({
      ...item,
      cluster: groups.get(item.id) ?? 0,
    });
    return {
      ctx,
      result: {
        network: {
          ...result.network,
          items: result.network.items.map(inGroup),
          description: `${result.network.description} Clusters: ${GROUP_METHOD}, seed ${GROUP_SEED}.`,
        },
        visualization: {
          ...result.visualization,
          items: result.visualization.items.map(inGroup),
        },
      },
    };
  };
  /** The mean year and the mean citations of the works behind an item, over the works that state one. */
  const meansOf = (raw: ProjectNetworkParams, ctx: ReturnType<typeof project>) => {
    // A network is drawn over at most 1000 works: two pages.
    const rows = [0, 500].flatMap(
      (offset) =>
        compute.dashboardWorks(ctx.merged.state, { ...ctx.opts, offset, limit: 500 }).rows,
    );
    const terms =
      raw.kind === "term-cooccurrence"
        ? termsBySource(compute.selectDashboard(ctx.merged.state, ctx.opts))
        : undefined;
    const holds = (row: (typeof rows)[number], id: string) =>
      raw.kind === "keyword-cooccurrence"
        ? row.keywords.includes(id)
        : terms !== undefined
          ? terms.get(row.sourceId)?.has(id) === true
          : raw.kind !== "coauthorship"
            ? row.sourceId === id
            : raw.entity === "organisation"
              ? row.institutions.includes(id)
              : raw.entity === "country"
                ? row.countries.includes(id)
                : row.authorIds.includes(id);
    const mean = (values: readonly (number | undefined)[]) => {
      const known = values.filter((value) => value !== undefined);
      return known.length === 0
        ? undefined
        : known.reduce((sum, value) => sum + value, 0) / known.length;
    };
    return (id: string) => {
      const works = rows.filter((row) => holds(row, id));
      const meanYear = mean(works.map((row) => row.year));
      const meanCitations = mean(works.map((row) => row.citation?.count));
      return {
        ...(meanYear === undefined ? {} : { meanYear }),
        ...(meanCitations === undefined ? {} : { meanCitations }),
      };
    };
  };
  return {
    projectSummary(raw: Infer<(typeof BIBLIOMETRIC_METHODS)["project.bibliometrics"]["params"]>) {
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
    projectWorks(
      raw: Infer<(typeof BIBLIOMETRIC_METHODS)["project.bibliometrics.works"]["params"]>,
    ) {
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
    projectNetwork(raw: ProjectNetworkParams) {
      const { ctx, result } = networkOf(raw);
      const means = meansOf(raw, ctx);
      const sourceAttribution = (item: (typeof result.network.items)[number]) =>
        item.id.includes("::S-") ? mapProjectSource(item.id, ctx) : {};
      const documentNodes = result.network.items.map((item) => ({
        ...item,
        ...sourceAttribution(item),
      }));
      const displayNodes = result.visualization.items.map((item) => ({
        ...item,
        ...means(item.id),
        ...sourceAttribution(item),
      }));
      const invalidRecords = ctx.entries.reduce((total, entry) => total + entry.invalidRecords, 0);
      return boundedResponse({
        ...result,
        invalidRecords,
        clustering: { method: GROUP_METHOD, seed: GROUP_SEED },
        selectionStatus: ctx.omitted.length ? "incomplete" : "complete",
        libraries: ctx.entries.map((x) => ({ libraryId: x.libraryId })),
        omittedLibraries: ctx.omitted,
        network: { ...result.network, items: documentNodes },
        visualization: { ...result.visualization, items: displayNodes },
        attribution: projectAttributions(ctx, new Set(result.network.items.map((item) => item.id))),
      });
    },
    projectNetworkVOSviewer(raw: ProjectNetworkParams) {
      return boundedResponse({ text: exportVOSviewerJSON(networkOf(raw).result.network) });
    },
    bibliometrics(p: Infer<(typeof BIBLIOMETRIC_METHODS)["library.bibliometrics"]["params"]>) {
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
    works(p: Infer<(typeof BIBLIOMETRIC_METHODS)["library.bibliometrics.works"]["params"]>) {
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
    network(p: Infer<(typeof BIBLIOMETRIC_METHODS)["library.network"]["params"]>) {
      params(BIBLIOMETRIC_METHODS["library.network"].params, p);
      const { state, invalidRecords } = open(p.libraryId);
      if (compute.selectDashboard(state, p).sources.length > 1000)
        throw refusal(
          "rejected",
          "A network is drawn from at most 1000 works. Choose a period or a kind in Filters.",
        );
      return boundedResponse({
        ...compute.dashboardNetwork(state, p),
        libraryId: p.libraryId,
        invalidRecords,
      });
    },
  };
}
