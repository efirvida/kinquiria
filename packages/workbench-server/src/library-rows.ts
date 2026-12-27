/** Which references the table shows and in which order: the filters and the sort of `library.sources`. */
import { readTaxonomy } from "@kinquiria/harness";
import {
  LibraryCatalog,
  type RetractionStanding,
  retractionMark,
  retractionStandings,
  type SourceView,
} from "@kinquiria/library";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import type { Methods } from "./methods.js";

type Params = Methods["library.sources"]["params"];

/** What a row says besides its view, read from the library's records once per request. */
export interface RowFacts {
  /** The day the source entered its library, by source id. */
  readonly added: ReadonlyMap<string, string>;
  /** What is known of the retraction of each source somebody was asked about. */
  readonly retractions: ReadonlyMap<string, RetractionStanding>;
  readonly enriched: ReadonlySet<string>;
  /** How many files each source has. */
  files(sourceId: string): number;
}

export function rowFacts(
  catalog: LibraryCatalog,
  files: (sourceId: string) => number = () => 0,
): RowFacts {
  const { state } = catalog;
  const admitted = new Map(state.imports.map((record) => [record.id, record.admittedAt]));
  return {
    added: new Map(
      state.sources.flatMap((source) => {
        const at = admitted.get(source.provenance.importId);
        return at === undefined ? [] : [[source.id, at] as const];
      }),
    ),
    retractions: retractionStandings(state),
    enriched: new Set(
      state.enrichments
        .filter((record) => record.status === "enriched")
        .map((record) => record.sourceId),
    ),
    files,
  };
}

/** How a reference is marked, by the libraries it is in: each library is read once. */
export function retractionMarks(
  scopes: readonly { readonly id: string; readonly root: string }[],
): (qualifiedRef: string) => ReturnType<typeof retractionMark> {
  const known = new Map<string, ReadonlyMap<string, RetractionStanding>>();
  return (qualifiedRef) => {
    const at = qualifiedRef.lastIndexOf(":");
    const id = qualifiedRef.slice(0, at);
    const root = scopes.find((scope) => scope.id === id)?.root;
    if (root === undefined) return undefined;
    let standings = known.get(id);
    if (standings === undefined) {
      standings = retractionStandings(LibraryCatalog.open(root).state);
      known.set(id, standings);
    }
    return retractionMark(standings.get(qualifiedRef.slice(at + 1)));
  };
}

/** What is known of the retraction of one reference, for its details; absent when nobody was asked. */
export function retractionOf(
  catalog: LibraryCatalog,
  sourceId: string,
  person: string,
): Methods["library.source"]["result"]["metadata"]["retraction"] {
  const standing = retractionStandings(catalog.state).get(sourceId);
  if (standing === undefined) return undefined;
  const { reported, by, silent, asOf, on, notice, notices, decision } = standing;
  const mark = retractionMark(standing);
  return {
    reported,
    by: [...by],
    asOf,
    ...(silent.length === 0 ? {} : { silent: [...silent] }),
    ...(on === undefined ? {} : { on }),
    ...(notice === undefined ? {} : { notice }),
    ...(notices.length === 0 ? {} : { notices: [...notices] }),
    ...(mark === undefined ? {} : { mark }),
    ...(decision === undefined
      ? {}
      : {
          decision: {
            accepted: decision.decision === "accepted",
            at: decision.ts,
            by: decision.actor.id,
            ...(decision.reason === undefined ? {} : { reason: decision.reason }),
            ...(decision.actor.id === person ? { byYou: true as const } : {}),
          },
        }),
  };
}

/** The references a theme holds, confirmed or proposed. */
export const themeRefs = (root: string, themeId: string): ReadonlySet<string> =>
  new Set(
    readTaxonomy(root)
      .assignments.filter((assignment) => assignment.themeId === themeId)
      .map((assignment) => assignment.ref),
  );

/** The themes of each reference that has one. */
export function themesByRef(
  root: string,
): ReadonlyMap<string, readonly { readonly id: string; readonly name: string }[]> {
  const { themes, assignments } = readTaxonomy(root);
  const names = new Map(themes.map(({ id, label }) => [id, label]));
  const found = new Map<string, { id: string; name: string }[]>();
  for (const { ref, themeId } of assignments) {
    const name = names.get(themeId);
    if (name !== undefined) found.set(ref, [...(found.get(ref) ?? []), { id: themeId, name }]);
  }
  return found;
}

export interface Narrowing {
  readonly facts: ReadonlyMap<string, RowFacts>;
  /** How many claims rest on each reference, by qualified ref. */
  readonly claims: ReadonlyMap<string, number>;
  readonly keywordsOf: (view: SourceView) => readonly string[];
  /** The normal forms of the preferred terms asked for, by library; absent when none was. */
  readonly terms: ReadonlyMap<string, ReadonlySet<string>> | undefined;
  /** The references of the theme asked for; absent when none was. */
  readonly theme: ReadonlySet<string> | undefined;
  /** The references marked as asked, to read or read; absent when that was not asked. */
  readonly reading?: ReadonlySet<string> | undefined;
}

/** The views that pass every filter asked for, in the order they came. */
export function narrow(
  views: readonly SourceView[],
  params: Params,
  { facts, claims, keywordsOf, terms, theme, reading }: Narrowing,
): SourceView[] {
  const { yearFrom, yearTo } = params;
  const wanted = new Set(params.keywords?.map(normalizeKeyword));
  const byKeyword = params.keywords !== undefined || terms !== undefined;
  return views.filter((view) => {
    const own = facts.get(view.libraryId);
    if (yearFrom !== undefined && !(view.year !== undefined && view.year >= yearFrom)) return false;
    if (yearTo !== undefined && !(view.year !== undefined && view.year <= yearTo)) return false;
    if (params.searchable !== undefined && view.searchable !== params.searchable) return false;
    if (
      byKeyword &&
      !keywordsOf(view)
        .map(normalizeKeyword)
        .some((form) => wanted.has(form) || terms?.get(view.libraryId)?.has(form) === true)
    )
      return false;
    if (theme !== undefined && !theme.has(view.qualifiedRef)) return false;
    if (reading !== undefined && !reading.has(view.qualifiedRef)) return false;
    if (params.usedInClaim === true && !claims.has(view.qualifiedRef)) return false;
    if (
      params.retracted === true &&
      !["reported", "retracted"].includes(retractionMark(own?.retractions.get(view.sourceId)) ?? "")
    )
      return false;
    return !(params.notEnriched === true && own?.enriched.has(view.sourceId) === true);
  });
}

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

const TEXT_ORDER = { not_indexed: 0, abstract_only: 1, full_text: 2 } as const;

interface OrderFacts {
  readonly claims: ReadonlyMap<string, number>;
  libraryName(libraryId: string): string;
}

/** Ordered by one column. A row that does not state the value is last, whichever the direction. */
export function ordered(
  views: readonly SourceView[],
  sort: Params["sort"],
  facts: ReadonlyMap<string, RowFacts>,
  { claims, libraryName }: OrderFacts,
): readonly SourceView[] {
  if (sort === undefined) return views;
  const valueIn = (view: SourceView): string | number | undefined => {
    switch (sort.by) {
      case "title":
        return view.title;
      case "author":
        return view.firstAuthor;
      case "year":
        return view.year;
      case "citedBy":
        return view.citations;
      case "venue":
        return view.venue;
      case "text":
        return TEXT_ORDER[view.searchable];
      case "library":
        return libraryName(view.libraryId);
      case "claims":
        return claims.get(view.qualifiedRef);
      case "files":
        return facts.get(view.libraryId)?.files(view.sourceId) || undefined;
      case "added":
        return facts.get(view.libraryId)?.added.get(view.sourceId);
    }
  };
  const way = sort.order === "asc" ? 1 : -1;
  return views
    .map((view) => ({ view, value: valueIn(view) }))
    .sort((a, b) => {
      if (a.value === undefined || b.value === undefined)
        return Number(a.value === undefined) - Number(b.value === undefined);
      return (
        way *
        (typeof a.value === "number" && typeof b.value === "number"
          ? a.value - b.value
          : collator.compare(String(a.value), String(b.value)))
      );
    })
    .map(({ view }) => view);
}
