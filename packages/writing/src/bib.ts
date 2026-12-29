/**
 * refs.bib is generated from the library, never typed.
 *
 * Entries are keyed by the stable internal source id, not by an import-scoped
 * citekey. Fields the library does not hold are reported, not invented.
 */
import { grouped, loadCatalogState } from "@kinquiria/library";

export interface BibProblem {
  readonly sourceId: string;
  readonly code: "source_unknown" | "missing_field";
  readonly detail: string;
}

export interface BibResult {
  readonly bib: string;
  readonly entries: ReadonlyMap<string, string>;
  readonly problems: readonly BibProblem[];
}

export interface BibDifference {
  readonly key: string;
  readonly kind: "missing" | "unexpected" | "modified";
}

export interface BibCheck {
  readonly ok: boolean;
  readonly differences: readonly BibDifference[];
}

const ENTRY_TYPE: Record<string, string> = {
  article: "article",
  book: "book",
  chapter: "incollection",
};

function bibEscape(value: string): string {
  return value.replace(/[\\{}&%$#_]/g, (c) => (c === "\\" ? "\\textbackslash{}" : `\\${c}`));
}

type CatalogState = ReturnType<typeof loadCatalogState>["state"];

/** What the library holds of a work, as a list of references writes it. A field nobody declared is absent. */
export interface CitedWork {
  /** The type of its BibTeX entry. */
  readonly type: string;
  readonly title: string;
  readonly authors: readonly { readonly family: string; readonly given?: string }[];
  readonly year?: string;
  readonly container?: string;
  readonly volume?: string;
  readonly pages?: string;
  readonly publisher?: string;
  readonly doi?: string;
  readonly arxiv?: string;
  readonly isbn?: string;
  readonly issn?: string;
  readonly url?: string;
  readonly abstract?: string;
}

/** What is asked of a state by id, looked up once: a list of references asks it for each one. */
const lookups = new WeakMap<CatalogState, ReturnType<typeof lookupOf>>();
const lookupOf = ({ sources, versions, authorships, authors }: CatalogState) => ({
  sources: new Map(sources.map((one) => [one.id, one])),
  versions: grouped(versions, ({ sourceId }) => sourceId),
  authorships: grouped(authorships, ({ sourceVersionId }) => sourceVersionId),
  authors: new Map(authors.map((one) => [one.id, one])),
});
function lookup(state: CatalogState) {
  const known = lookups.get(state) ?? lookupOf(state);
  lookups.set(state, known);
  return known;
}

/** A work of the library, by its source id; undefined when the library has none with that id. */
export function citedWork(state: CatalogState, id: string): CitedWork | undefined {
  const by = lookup(state);
  const source = by.sources.get(id);
  if (!source) return undefined;
  const versions = by.versions.get(id) ?? [];
  // Prefer the published form; fall back to the first version by id.
  const version = versions.find((v) => v.versionKind === "publication") ?? versions[0];
  const authors = (by.authorships.get(version?.id ?? "") ?? [])
    .toSorted((a, b) => a.position - b.position)
    .map((a) => by.authors.get(a.authorId))
    .filter((a): a is NonNullable<typeof a> => a !== undefined)
    .map((a) =>
      a.familyName && a.givenName
        ? { family: a.familyName, given: a.givenName }
        : { family: a.displayName },
    );
  const identifier = (scheme: string) => source.externalIds.find((e) => e.scheme === scheme)?.value;
  const declaredType = version?.entryType?.toLowerCase();
  const type =
    source.workKind === "preprint" || identifier("arxiv")
      ? "misc"
      : source.workKind === "chapter" &&
          (declaredType === "inproceedings" || declaredType === "conference")
        ? "inproceedings"
        : (ENTRY_TYPE[source.workKind ?? ""] ?? "misc");
  const field = <K extends keyof CitedWork>(name: K, value: string | undefined) =>
    value === undefined || value.trim() === "" ? {} : { [name]: value.trim() };
  return {
    type,
    title: source.title,
    authors,
    ...field("year", version?.issued?.match(/^\d{4}/)?.[0]),
    ...field("container", version?.container),
    ...field("volume", version?.volume),
    ...field("pages", version?.pages),
    ...field("publisher", version?.publisher),
    ...field("doi", identifier("doi")),
    ...field("arxiv", identifier("arxiv")),
    ...field("isbn", identifier("isbn")),
    ...field("issn", identifier("issn")),
    ...field("url", identifier("url")),
    ...field("abstract", versions.find((v) => v.abstract !== undefined)?.abstract),
  };
}

/** The entry of a work under the key given; the content rules are the same for every caller. */
export function bibtexEntry(
  work: CitedWork,
  key: string,
  /** What goes after what a citation needs: the abstract and the keywords of an exported reference. */
  extra: readonly (readonly [string, string | undefined])[] = [],
): string {
  const { type } = work;
  const field = (name: string, value: string | undefined): [string, string][] =>
    value === undefined ? [] : [[name, bibEscape(value)]];
  // What the version record declares, in the field each entry type reads it from. The library keeps no issue number.
  const declared: [string, string][] =
    type === "article"
      ? [
          ...field("journal", work.container),
          ...field("volume", work.volume),
          ...field("pages", work.pages),
        ]
      : type === "incollection" || type === "inproceedings"
        ? [
            ...field("booktitle", work.container),
            ...field("volume", work.volume),
            ...field("pages", work.pages),
            ...field("publisher", work.publisher),
          ]
        : type === "book"
          ? [
              ...field("series", work.container),
              ...field("volume", work.volume),
              ...field("publisher", work.publisher),
            ]
          : [...field("howpublished", work.container), ...field("publisher", work.publisher)];
  const raw = (name: string, value: string | undefined): [string, string][] =>
    value === undefined ? [] : [[name, value]];
  const fields: [string, string][] = [
    ...(work.authors.length > 0
      ? field(
          "author",
          work.authors
            .map(({ family, given }) => (given === undefined ? family : `${family}, ${given}`))
            .join(" and "),
        )
      : []),
    ...field("title", work.title),
    ...raw("year", work.year),
    ...declared,
    ...raw("doi", work.doi),
    ...raw("url", work.url),
    ...raw("eprint", work.arxiv),
    ...raw("archivePrefix", work.arxiv === undefined ? undefined : "arXiv"),
    ...extra.flatMap(([name, value]) => field(name, value)),
  ];
  return `@${type}{${key},\n${fields.map(([k, v]) => `  ${k} = {${v}}`).join(",\n")}\n}\n`;
}

/** One entry of the .bib for one source, with what its record lacks. */
function bibEntry(
  state: CatalogState,
  id: string,
  key: string,
): { entry?: string; problems: BibProblem[] } {
  const work = citedWork(state, id);
  if (work === undefined)
    return {
      problems: [{ sourceId: id, code: "source_unknown", detail: "no such source in the library" }],
    };
  const missing = [
    ...(work.authors.length === 0 ? ["author"] : []),
    ...(work.year === undefined ? ["year"] : []),
  ];
  // A missing field is reported with the entry, which is still written.
  return {
    entry: bibtexEntry(work, key),
    problems:
      missing.length === 0
        ? []
        : [
            {
              sourceId: id,
              code: "missing_field",
              detail: `no ${missing.join(", ")} in the library`,
            },
          ],
  };
}

export function generateBib(libraryRoot: string, sourceIds: readonly string[]): BibResult {
  const { state } = loadCatalogState(libraryRoot);
  const problems: BibProblem[] = [];
  const entries = new Map<string, string>();
  for (const id of [...new Set(sourceIds)].sort()) {
    const made = bibEntry(state, id, id);
    problems.push(...made.problems);
    if (made.entry !== undefined) entries.set(id, made.entry);
  }
  return { bib: [...entries.values()].join("\n"), entries, problems };
}

/** A source of one library, to be written under the citation key a manuscript cites it by. */
export interface KeyedSource {
  readonly libraryRoot: string;
  readonly sourceId: string;
  readonly key: string;
}

/**
 * The entries of exactly these sources, from any number of libraries, each keyed by the key given (never by
 * the source id, which two libraries can share). Ordered by key so the same input gives the same bytes. The
 * first of two requests for one key wins; the caller keeps keys unique.
 */
export function generateKeyedBib(sources: readonly KeyedSource[]): BibResult {
  const states = new Map<string, CatalogState>();
  const problems: BibProblem[] = [];
  const entries = new Map<string, string>();
  for (const { libraryRoot, sourceId, key } of sources) {
    if (entries.has(key)) continue;
    let state = states.get(libraryRoot);
    if (state === undefined) {
      state = loadCatalogState(libraryRoot).state;
      states.set(libraryRoot, state);
    }
    const made = bibEntry(state, sourceId, key);
    problems.push(...made.problems);
    if (made.entry !== undefined) entries.set(key, made.entry);
  }
  const ordered = new Map([...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return { bib: [...ordered.values()].join("\n"), entries: ordered, problems };
}

function parseEntries(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const starts = [...text.matchAll(/^@\w+\{([^,\s]+),/gm)];
  starts.forEach((m, i) => {
    const end = starts[i + 1]?.index ?? text.length;
    out.set(m[1] as string, text.slice(m.index ?? 0, end).trim());
  });
  return out;
}

/** bib.check: the file must equal what the library generates. Hand edits are findings. */
export function checkBib(
  libraryRoot: string,
  sourceIds: readonly string[],
  existing: string,
): BibCheck {
  const expected = generateBib(libraryRoot, sourceIds).entries;
  const actual = parseEntries(existing);
  const differences: BibDifference[] = [];
  for (const [key, entry] of expected) {
    const have = actual.get(key);
    if (have === undefined) differences.push({ key, kind: "missing" });
    else if (have !== entry.trim()) differences.push({ key, kind: "modified" });
  }
  for (const key of actual.keys()) {
    if (!expected.has(key)) differences.push({ key, kind: "unexpected" });
  }
  return { ok: differences.length === 0, differences };
}
