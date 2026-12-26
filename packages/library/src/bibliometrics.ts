import { withPeople } from "./authors.js";
import type { CatalogState } from "./catalog.js";
import { affiliationDecisionsByText, affiliationKey } from "./curation.js";
import { grouped } from "./grouped.js";
import { groupKeywordLabels, printedKeywords } from "./keywords.js";
import { normalizeYear } from "./normalize.js";

export interface BibliometricRow {
  readonly key: string;
  readonly label?: string;
  readonly count: number;
}

/** Coverage is over units, not the sum of rows: one unit can have several keys. */
export interface BibliometricTable {
  readonly rows: readonly BibliometricRow[];
  readonly counted: number;
  readonly missing: number;
  readonly note: string;
}

export interface Bibliometrics {
  readonly byYear: BibliometricTable;
  readonly byAuthor: BibliometricTable;
  readonly byKeyword: BibliometricTable;
  readonly byInstitution: BibliometricTable;
  readonly byCountry: BibliometricTable;
  readonly coauthorship: {
    readonly edges: readonly { readonly a: string; readonly b: string; readonly weight: number }[];
    readonly authors: number;
    readonly sourcesWithOneAuthor: number;
  };
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const increment = (counts: Map<string, number>, key: string) =>
  counts.set(key, (counts.get(key) ?? 0) + 1);

/**
 * Derived tables over held sources and their version-level authorships. No I/O or
 * identity inference. `top` defaults to 20 and caps at 100; coverage is untruncated.
 */
export function bibliometrics(
  recorded: CatalogState,
  options: { readonly top?: number } = {},
): Bibliometrics {
  // The authors a person said are one count as one (ADR-0011 decision 5).
  const state = withPeople(recorded);
  const requested = options.top ?? 20;
  const top = Number.isNaN(requested) ? 20 : Math.max(0, Math.min(100, Math.floor(requested)));
  const sourceIds = new Set(state.sources.map((source) => source.id));
  const versions = state.versions.filter((version) => sourceIds.has(version.sourceId));
  const versionsBySource = grouped(versions, (version) => version.sourceId);
  const sourceByVersion = new Map(versions.map((version) => [version.id, version.sourceId]));
  const authorships = state.authorships.filter((item) => sourceByVersion.has(item.sourceVersionId));
  const authors = new Map(state.authors.map((author) => [author.id, author]));
  const yearCounts = new Map<string, number>();
  const authorCounts = new Map<string, number>();
  const keywordCounts = new Map<string, number>();
  const decisions = affiliationDecisionsByText(state);
  const institutionCounts = new Map<string, number>();
  const countryCounts = new Map<string, number>();
  const forms = new Map(
    groupKeywordLabels(state.keywordLabels).flatMap((group) =>
      group.labelIds.map((id) => [id, group.normalForm] as const),
    ),
  );
  let yearsCounted = 0;
  let keywordsCounted = 0;
  let institutionsCounted = 0;
  let countriesCounted = 0;
  const peopleBySource = new Map<string, Set<string>>();
  for (const source of state.sources) {
    // ISO dates and bare years sort chronologically; unparseable dates cannot
    // establish an earlier version and do not supply a guessed year.
    const earliest = (versionsBySource.get(source.id) ?? [])
      .filter((version) => normalizeYear(version.issued ?? "") !== undefined)
      .sort(
        (a, b) => byText(a.issued?.trim() ?? "", b.issued?.trim() ?? "") || byText(a.id, b.id),
      )[0];
    const year = normalizeYear(earliest?.issued ?? "");
    if (year !== undefined) {
      increment(yearCounts, String(year));
      yearsCounted++;
    }
    const keys = new Set(
      source.keywordLabels.flatMap((id) => {
        const form = forms.get(id);
        return form === undefined ? [] : [form];
      }),
    );
    if (keys.size > 0) keywordsCounted++;
    for (const key of keys) increment(keywordCounts, key);
  }
  for (const item of authorships) {
    increment(authorCounts, item.authorId);
    const sourceId = sourceByVersion.get(item.sourceVersionId);
    if (sourceId !== undefined) {
      const people = peopleBySource.get(sourceId) ?? new Set<string>();
      people.add(item.authorId);
      peopleBySource.set(sourceId, people);
    }
    // A person's ROR decision (#156) resolves a free-text affiliation the provider left unlinked.
    const resolved = (item.affiliations ?? []).map((affiliation) => {
      const decided =
        affiliation.ror === undefined ? decisions.get(affiliationKey(affiliation.text)) : undefined;
      return {
        institution: affiliation.ror ?? decided?.ror ?? affiliation.text,
        country: affiliation.country ?? decided?.country,
      };
    });
    const institutions = new Set(resolved.map((r) => r.institution));
    const countries = new Set(
      resolved.flatMap((r) => (r.country === undefined ? [] : [r.country])),
    );
    if (institutions.size > 0) institutionsCounted++;
    if (countries.size > 0) countriesCounted++;
    for (const key of institutions) increment(institutionCounts, key);
    for (const key of countries) increment(countryCounts, key);
  }
  const pairCounts = new Map<string, Map<string, number>>();
  const participating = new Set<string>();
  let sourcesWithOneAuthor = 0;
  for (const people of peopleBySource.values()) {
    const ids = [...people].sort(byText);
    for (const id of ids) participating.add(id);
    if (ids.length === 1) sourcesWithOneAuthor++;
    for (const [index, a] of ids.entries()) {
      const pairs = pairCounts.get(a) ?? new Map<string, number>();
      for (const b of ids.slice(index + 1)) increment(pairs, b);
      pairCounts.set(a, pairs);
    }
  }
  const table = (
    counts: Map<string, number>,
    counted: number,
    total: number,
    note: string,
    labels?: ReadonlyMap<string, string>,
  ): BibliometricTable => ({
    rows: [...counts]
      .sort(([a, x], [b, y]) => y - x || byText(a, b))
      .slice(0, top)
      .map(([key, count]) => ({
        key,
        ...(labels?.has(key) ? { label: labels.get(key) as string } : {}),
        count,
      })),
    counted,
    missing: total - counted,
    note,
  });
  const noOrcid = [...authorCounts.keys()].filter(
    (id) => (authors.get(id)?.orcids.length ?? 0) === 0,
  ).length;
  return {
    byYear: table(
      yearCounts,
      yearsCounted,
      state.sources.length,
      "Sources with no parsable year are not counted; earliest parsable issued version supplies the year.",
    ),
    byAuthor: table(
      authorCounts,
      authorships.length,
      authorships.length,
      `No authorships excluded; ${noOrcid} counted authors have no ORCID.`,
      new Map(state.authors.map((author) => [author.id, author.displayName])),
    ),
    byKeyword: table(
      keywordCounts,
      keywordsCounted,
      state.sources.length,
      "Sources with no keywords having a nonempty normal form are not counted; each source counts once per normal form.",
      printedKeywords(state.keywordLabels, state.sources),
    ),
    byInstitution: table(
      institutionCounts,
      institutionsCounted,
      authorships.length,
      "Authorships with no affiliation are not counted; each authorship counts once per institution key.",
    ),
    byCountry: table(
      countryCounts,
      countriesCounted,
      authorships.length,
      "Authorships with no country on their affiliations are not counted; each authorship counts once per country.",
    ),
    coauthorship: {
      edges: [...pairCounts]
        .flatMap(([a, pairs]) => [...pairs].map(([b, weight]) => ({ a, b, weight })))
        .sort((a, b) => b.weight - a.weight || byText(a.a, b.a) || byText(a.b, b.b))
        .slice(0, top),
      authors: participating.size,
      sourcesWithOneAuthor,
    },
  };
}
