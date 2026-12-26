import { withPeople } from "./authors.js";
import type { CatalogState } from "./catalog.js";
import { affiliationDecisionsByText, affiliationKey } from "./curation.js";
import { groupKeywordLabels, printedKeywords } from "./keywords.js";
import { chosenTerms, TERM_LIMIT, termsBySource } from "./network-terms.js";

export type CountingMethod = "full" | "fractional";
export type NetworkKind =
  | "coauthorship"
  | "keyword-cooccurrence"
  | "term-cooccurrence"
  | "citation"
  | "cocitation"
  | "bibliographic-coupling";
export interface NetworkOptions {
  readonly counting?: CountingMethod;
  readonly collectionId?: string;
  readonly minOccurrences?: number;
  readonly minLinkStrength?: number;
}
export interface NetworkItem {
  readonly id: string;
  readonly label: string;
  readonly weight: number;
  readonly cluster?: number;
  readonly x?: number;
  readonly y?: number;
}
export interface BibliometricNetwork {
  readonly kind: NetworkKind;
  readonly entity: string;
  readonly counting: CountingMethod;
  readonly expansion?: "none" | "normal-form" | "concepts";
  readonly thresholds: { readonly minOccurrences: number; readonly minLinkStrength: number };
  readonly items: readonly NetworkItem[];
  readonly links: readonly {
    readonly source: string;
    readonly target: string;
    readonly weight: number;
  }[];
  readonly coverage: {
    readonly denominator: number;
    readonly counted: number;
    readonly missing: number;
    readonly reasons: Readonly<Record<string, number>>;
    readonly sourcesWithoutReferences: number;
    readonly unresolvedAffiliations: number;
    readonly incompleteProviders: readonly string[];
    readonly providerCompleteness: "unknown";
    readonly droppedItems: number;
    readonly droppedLinks: number;
  };
  readonly description: string;
}
type Membership = Map<string, string[]>;
const unique = (ids: readonly string[]) => [...new Set(ids)].sort();

/** All builders share validation, deduplication, accumulation and threshold accounting. */
function context(state: CatalogState, options: NetworkOptions) {
  const counting = options.counting ?? "full";
  if (!["full", "fractional"].includes(counting)) throw new Error("invalid counting method");
  const thresholds = {
    minOccurrences: options.minOccurrences ?? 0,
    minLinkStrength: options.minLinkStrength ?? 0,
  };
  for (const value of Object.values(thresholds))
    if (!Number.isFinite(value) || value < 0)
      throw new Error("threshold must be finite non-negative");
  const sources = state.sources.filter(
    (s) => options.collectionId === undefined || s.collectionIds.includes(options.collectionId),
  );
  const sourceIds = new Set(sources.map((s) => s.id));
  const versions = new Map(state.versions.map((v) => [v.id, v.sourceId]));
  const labels = new Map<string, string>();
  const occurrences = new Map<string, number>();
  const links = new Map<string, { source: string; target: string; weight: number }>();
  const add = (a: string, b: string, weight: number) => {
    if (a === b) return;
    const [source, target] = [a, b].sort() as [string, string];
    const key = JSON.stringify([source, target]);
    const prior = links.get(key);
    links.set(key, { source, target, weight: (prior?.weight ?? 0) + weight });
  };
  const pairs = (ids: readonly string[]) => {
    const keys = unique(ids);
    for (const [i, a] of keys.entries())
      for (const b of keys.slice(i + 1)) add(a, b, counting === "full" ? 1 : 1 / (keys.length - 1));
  };
  const observe = (ids: readonly string[]) => {
    for (const id of unique(ids)) occurrences.set(id, (occurrences.get(id) ?? 0) + 1);
  };
  const finish = (
    kind: NetworkKind,
    entity: string,
    counted: number,
    reasons: Record<string, number>,
    extras: {
      sourcesWithoutReferences?: number;
      unresolvedAffiliations?: number;
      expansion?: BibliometricNetwork["expansion"];
      /** Items left out before they were counted. */
      leftOut?: number;
      note?: string;
    } = {},
  ): BibliometricNetwork => {
    const items = [...occurrences]
      .filter(([, n]) => n >= thresholds.minOccurrences)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, weight]) => ({ id, label: labels.get(id) ?? id, weight }));
    const kept = new Set(items.map((i) => i.id));
    const keptLinks = [...links.values()]
      .filter(
        (l) => kept.has(l.source) && kept.has(l.target) && l.weight >= thresholds.minLinkStrength,
      )
      .sort((a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target));
    const missing = sources.length - counted;
    const coverage = {
      denominator: sources.length,
      counted,
      missing,
      reasons,
      sourcesWithoutReferences: extras.sourcesWithoutReferences ?? 0,
      unresolvedAffiliations: extras.unresolvedAffiliations ?? 0,
      incompleteProviders: unique(
        state.imports.flatMap((i) =>
          i.provider !== undefined && (i.coverage === undefined || i.coverage.returned < i.entries)
            ? [i.provider]
            : [],
        ),
      ),
      providerCompleteness: "unknown" as const,
      droppedItems: occurrences.size - items.length + (extras.leftOut ?? 0),
      droppedLinks: links.size - keptLinks.length,
    };
    return {
      kind,
      entity,
      counting,
      ...(extras.expansion === undefined ? {} : { expansion: extras.expansion }),
      thresholds,
      items,
      links: keptLinks,
      coverage,
      description: `${kind} (${entity}); ${counting} counting; minOccurrences=${thresholds.minOccurrences}; minLinkStrength=${thresholds.minLinkStrength}; denominator=${sources.length} sources; counted=${counted}; missing=${missing}. Item weights are source occurrences before thresholds. Undirected links; reciprocal citations are summed. Provider completeness is unknown; stored references are not necessarily complete. Fractional pairs contribute 1/(n-1); citation contributes 1/outdegree, divided over aggregated endpoint pairs.${extras.note === undefined ? "" : ` ${extras.note}`}`,
    };
  };
  return { counting, sources, sourceIds, versions, labels, observe, add, pairs, finish };
}

/** Full: one per distinct pair per source. Fractional: 1/(n-1) for n distinct entities. */
export function buildCoauthorship(
  recorded: CatalogState,
  options: NetworkOptions & { readonly entity?: "author" | "organisation" | "country" } = {},
): BibliometricNetwork {
  const state = withPeople(recorded);
  const c = context(state, options);
  const entity = options.entity ?? "author";
  if (!["author", "organisation", "country"].includes(entity))
    throw new Error("invalid coauthorship entity");
  const decisions = affiliationDecisionsByText(state);
  const bySource: Membership = new Map();
  let unresolvedAffiliations = 0;
  for (const a of state.authors) c.labels.set(a.id, a.displayName);
  for (const a of state.authorships) {
    const source = c.versions.get(a.sourceVersionId);
    if (source === undefined || !c.sourceIds.has(source) || a.role !== "author") continue;
    const ids: string[] = [];
    if (entity === "author") ids.push(a.authorId);
    else
      for (const affiliation of a.affiliations ?? []) {
        const decision =
          affiliation.ror === undefined
            ? decisions.get(affiliationKey(affiliation.text))
            : undefined;
        const ror = affiliation.ror ?? decision?.ror ?? undefined;
        const country = affiliation.country ?? decision?.country;
        if (ror === undefined) unresolvedAffiliations++;
        const id = entity === "organisation" ? ror : country;
        if (id !== undefined) {
          ids.push(id);
          c.labels.set(id, entity === "organisation" ? affiliation.text : id);
        }
      }
    bySource.set(source, unique([...(bySource.get(source) ?? []), ...ids]));
  }
  let counted = 0;
  for (const source of c.sources) {
    const ids = bySource.get(source.id) ?? [];
    if (ids.length) counted++;
    c.observe(ids);
    c.pairs(ids);
  }
  return c.finish(
    "coauthorship",
    entity,
    counted,
    { "without requested author or resolved affiliation field": c.sources.length - counted },
    { unresolvedAffiliations },
  );
}

/** Concepts replaces bound labels with concepts in force and retains unbound raw labels. */
export function buildKeywordCooccurrence(
  state: CatalogState,
  options: NetworkOptions & { readonly expansion?: "none" | "normal-form" | "concepts" } = {},
): BibliometricNetwork {
  const c = context(state, options);
  const expansion = options.expansion ?? "none";
  if (!["none", "normal-form", "concepts"].includes(expansion))
    throw new Error("invalid keyword expansion");
  const bindings = new Map<string, string[]>();
  for (const label of state.keywordLabels) {
    c.labels.set(label.id, label.label);
    bindings.set(label.id, [label.id]);
  }
  if (expansion === "normal-form") {
    const names = printedKeywords(state.keywordLabels, c.sources);
    for (const group of groupKeywordLabels(state.keywordLabels)) {
      c.labels.set(group.normalForm, names.get(group.normalForm) ?? group.normalForm);
      for (const id of group.labelIds) bindings.set(id, [group.normalForm]);
    }
  }
  if (expansion === "concepts") {
    const approved = new Map<string, string[]>();
    for (const concept of state.concepts) {
      c.labels.set(concept.id, concept.preferredLabel);
      for (const eq of concept.equivalences)
        approved.set(eq.labelId, [...(approved.get(eq.labelId) ?? []), concept.id]);
    }
    for (const [id, ids] of approved) bindings.set(id, unique(ids));
  }
  let counted = 0;
  for (const source of c.sources) {
    const ids = unique(source.keywordLabels.flatMap((id) => bindings.get(id) ?? []));
    if (ids.length) counted++;
    c.observe(ids);
    c.pairs(ids);
  }
  return c.finish(
    "keyword-cooccurrence",
    "keyword",
    counted,
    { "without usable keywords": c.sources.length - counted },
    { expansion },
  );
}

/** The terms of titles and abstracts, linked by the works that use both (network-terms.ts). */
export function buildTermCooccurrence(
  state: CatalogState,
  options: NetworkOptions = {},
): BibliometricNetwork {
  const c = context(state, options);
  const bySource = termsBySource({ sources: c.sources, versions: state.versions });
  const { terms, seen } = chosenTerms(bySource, options.minOccurrences ?? 0);
  let counted = 0;
  for (const source of c.sources) {
    const found = bySource.get(source.id) ?? new Set<string>();
    if (found.size > 0) counted++;
    const ids = [...found].filter((term) => terms.has(term));
    c.observe(ids);
    c.pairs(ids);
  }
  return c.finish(
    "term-cooccurrence",
    "term",
    counted,
    { "without a term in the title or the abstract": c.sources.length - counted },
    {
      leftOut: seen - terms.size,
      note: `Terms are runs of one to three words of titles and stored abstracts in their normal form; the ${TERM_LIMIT} in most works are kept.`,
    },
  );
}

export interface CitationNetworkOptions extends NetworkOptions {
  readonly entity?: "document" | "source" | "author";
}
function citationNetwork(
  recorded: CatalogState,
  options: CitationNetworkOptions,
  kind: "citation" | "cocitation" | "bibliographic-coupling",
): BibliometricNetwork {
  const state = withPeople(recorded);
  const c = context(state, options);
  const entity = options.entity ?? "document";
  if (!["document", "source", "author"].includes(entity))
    throw new Error("invalid citation entity");
  const members: Membership = new Map();
  for (const source of c.sources) {
    const ids =
      entity === "document"
        ? [source.id]
        : entity === "source"
          ? state.versions
              .filter((v) => v.sourceId === source.id && v.container !== undefined)
              .map((v) => `journal:${v.container}`)
          : state.authorships
              .filter((a) => a.role === "author" && c.versions.get(a.sourceVersionId) === source.id)
              .map((a) => a.authorId);
    members.set(source.id, unique(ids));
    c.labels.set(source.id, source.title);
    for (const id of ids) if (entity === "source") c.labels.set(id, id.slice(8));
  }
  for (const a of state.authors) c.labels.set(a.id, a.displayName);
  // Repeated mentions and references across versions do not inflate source-level links.
  const references: Membership = new Map();
  for (const edge of state.edges) {
    const citing = c.versions.get(edge.citingVersionId);
    if (citing === undefined || !c.sourceIds.has(citing)) continue;
    references.set(citing, unique([...(references.get(citing) ?? []), edge.citedSourceId]));
  }
  let noReferences = 0;
  let noField = 0;
  for (const source of c.sources) {
    if (!references.get(source.id)?.length) noReferences++;
    else if (!members.get(source.id)?.length) noField++;
    c.observe(members.get(source.id) ?? []);
  }
  const project = (a: string, b: string, weight: number) => {
    const left = members.get(a) ?? [];
    const right = members.get(b) ?? [];
    for (const x of left)
      for (const y of right)
        c.add(x, y, c.counting === "full" ? weight : weight / (left.length * right.length));
  };
  if (kind === "citation")
    for (const [source, refs] of references)
      for (const target of refs)
        project(source, target, c.counting === "full" ? 1 : 1 / refs.length);
  if (kind === "cocitation")
    for (const refs of references.values()) {
      for (const [i, a] of refs.entries())
        for (const b of refs.slice(i + 1))
          project(a, b, c.counting === "full" ? 1 : 1 / (refs.length - 1));
    }
  if (kind === "bibliographic-coupling") {
    const citingByReference: Membership = new Map();
    for (const [source, refs] of references)
      for (const ref of refs)
        citingByReference.set(ref, [...(citingByReference.get(ref) ?? []), source]);
    for (const citing of citingByReference.values())
      for (const [i, a] of citing.entries())
        for (const b of citing.slice(i + 1))
          project(a, b, c.counting === "full" ? 1 : 1 / (citing.length - 1));
  }
  return c.finish(
    kind,
    entity,
    c.sources.length - noReferences - noField,
    { "no stored references": noReferences, "without requested entity field": noField },
    { sourcesWithoutReferences: noReferences },
  );
}
/** Citation endpoints are restricted to the selection; outdegree includes all stored references. */
export function buildCitation(
  state: CatalogState,
  options: CitationNetworkOptions = {},
): BibliometricNetwork {
  return citationNetwork(state, options, "citation");
}
/** Each citing source contributes a reference pair, full 1 or fractional 1/(reference count-1). */
export function buildCocitation(
  state: CatalogState,
  options: CitationNetworkOptions = {},
): BibliometricNetwork {
  return citationNetwork(state, options, "cocitation");
}
/** Each shared reference contributes 1, or 1/(number of selected citing sources-1). */
export function buildBibliographicCoupling(
  state: CatalogState,
  options: CitationNetworkOptions = {},
): BibliometricNetwork {
  return citationNetwork(state, options, "bibliographic-coupling");
}
