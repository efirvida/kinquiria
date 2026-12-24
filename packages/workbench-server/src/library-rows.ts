/** Which references the table shows and in which order: the filters and the sort of `library.sources`. */
import { readTaxonomy } from "@kinquiria/harness";
import type { LibraryCatalog, SourceView } from "@kinquiria/library";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import type { Methods } from "./methods.js";

type Params = Methods["library.sources"]["params"];

/** What a row says besides its view, read from the library's records once per request. */
export interface RowFacts {
  /** The day the source entered its library, by source id. */
  readonly added: ReadonlyMap<string, string>;
  readonly retracted: ReadonlySet<string>;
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
    retracted: new Set(
      state.descriptors.filter((d) => d.fields.retracted === true).map((d) => d.sourceId),
    ),
    enriched: new Set(
      state.enrichments
        .filter((record) => record.status === "enriched")
        .map((record) => record.sourceId),
    ),
    files,
  };
}

/** What the sources state about a retraction: reported when one says so; absent when none was asked about it. */
export function retractionOf(
  catalog: LibraryCatalog,
  sourceId: string,
): { reported: boolean; by: string[]; asOf: string } | undefined {
  const stated = catalog.state.descriptors.filter(
    (record) => record.sourceId === sourceId && record.fields.retracted !== undefined,
  );
  if (stated.length === 0) return undefined;
  const reported = stated.some((record) => record.fields.retracted === true);
  const saying = stated.filter((record) => record.fields.retracted === reported);
  return {
    reported,
    by: [...new Set(saying.map((record) => record.provider))].sort(),
    asOf:
      saying
        .map((record) => record.asOf)
        .sort()
        .at(-1) ?? "",
  };
}

/** The references a theme holds, confirmed or proposed. */
export const themeRefs = (root: string, themeId: string): ReadonlySet<string> =>
  new Set(
    readTaxonomy(root)
      .assignments.filter((assignment) => assignment.themeId === themeId)
      .map((assignment) => assignment.ref),
  );

export interface Narrowing {
  readonly facts: ReadonlyMap<string, RowFacts>;
  /** How many claims rest on each reference, by qualified ref. */
  readonly claims: ReadonlyMap<string, number>;
  readonly keywordsOf: (view: SourceView) => readonly string[];
  /** The normal forms of the preferred terms asked for, by library; absent when none was. */
  readonly terms: ReadonlyMap<string, ReadonlySet<string>> | undefined;
  /** The references of the theme asked for; absent when none was. */
  readonly theme: ReadonlySet<string> | undefined;
}

/** The views that pass every filter asked for, in the order they came. */
export function narrow(
  views: readonly SourceView[],
  params: Params,
  { facts, claims, keywordsOf, terms, theme }: Narrowing,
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
    if (params.usedInClaim === true && !claims.has(view.qualifiedRef)) return false;
    if (params.retracted === true && own?.retracted.has(view.sourceId) !== true) return false;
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
