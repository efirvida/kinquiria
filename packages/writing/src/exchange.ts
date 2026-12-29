/**
 * References as a file that another reference manager reads: BibTeX, RIS or CSL-JSON. It carries what the library holds of
 * each work, with its abstract and its keywords, and nothing that was not declared. The same fields come back when the file
 * is imported into another library.
 */
import { loadCatalogState, plainText } from "@kinquiria/library";
import { bibtexEntry, type CitedWork, citedWork, type KeyedSource } from "./bib.js";

export type ExportFormat = "bibtex" | "ris" | "csl";

export interface KeyedReference extends KeyedSource {
  readonly keywords: readonly string[];
}

export interface ExportResult {
  readonly text: string;
  /** How many references are in it. */
  readonly count: number;
}

const RIS_TYPE: Readonly<Record<string, string>> = {
  article: "JOUR",
  book: "BOOK",
  incollection: "CHAP",
  inproceedings: "CPAPER",
};
const CSL_TYPE: Readonly<Record<string, string>> = {
  article: "article-journal",
  book: "book",
  incollection: "chapter",
  inproceedings: "paper-conference",
};

/** A value of RIS is one line. */
const line = (value: string) => value.replace(/\s+/g, " ").trim();

function ris(work: CitedWork, key: string, keywords: readonly string[]): string {
  const [from, to] = work.pages?.split(/\s*[-–—]+\s*/, 2) ?? [];
  const rows: [string, string | undefined][] = [
    ["TY", RIS_TYPE[work.type] ?? (work.arxiv === undefined ? "GEN" : "UNPB")],
    ["ID", key],
    ...work.authors.map(({ family, given }): [string, string] => [
      "AU",
      given === undefined ? family : `${family}, ${given}`,
    ]),
    ["TI", work.title],
    ["PY", work.year],
    [work.type === "article" ? "JO" : "T2", work.container],
    ["VL", work.volume],
    ["SP", from],
    ["EP", to],
    ["PB", work.publisher],
    ["DO", work.doi],
    ["SN", work.isbn ?? work.issn],
    ["UR", work.url ?? (work.arxiv && `https://arxiv.org/abs/${work.arxiv}`)],
    ...keywords.map((word): [string, string] => ["KW", word]),
    ["AB", work.abstract],
  ];
  return `${rows.flatMap(([tag, value]) => (value === undefined || value === "" ? [] : [`${tag}  - ${line(value)}`])).join("\n")}\nER  - \n`;
}

const csl = (work: CitedWork, key: string, keywords: readonly string[]) => ({
  id: key,
  type: CSL_TYPE[work.type] ?? "article",
  title: work.title,
  ...(work.authors.length === 0
    ? {}
    : {
        author: work.authors.map(({ family, given }) =>
          given === undefined ? { literal: family } : { family, given },
        ),
      }),
  ...(work.year === undefined ? {} : { issued: { "date-parts": [[Number(work.year)]] } }),
  "container-title": work.container,
  volume: work.volume,
  page: work.pages,
  publisher: work.publisher,
  DOI: work.doi,
  ISBN: work.isbn,
  ISSN: work.issn,
  URL: work.url ?? (work.arxiv && `https://arxiv.org/abs/${work.arxiv}`),
  keyword: keywords.length === 0 ? undefined : keywords.join(", "),
  abstract: work.abstract,
});

/** The references given, in the order given. One that its library does not hold is left out, and `count` says so. */
export function exportReferences(
  references: readonly KeyedReference[],
  format: ExportFormat,
  /** The summary of a work is of who published it: a file that is made public goes without them. */
  { abstracts = true }: { readonly abstracts?: boolean } = {},
): ExportResult {
  const states = new Map<string, ReturnType<typeof loadCatalogState>["state"]>();
  const works = references.flatMap(({ libraryRoot, sourceId, key, keywords }) => {
    const state = states.get(libraryRoot) ?? loadCatalogState(libraryRoot).state;
    states.set(libraryRoot, state);
    const work = citedWork(state, sourceId);
    if (work === undefined) return [];
    // Libraries of before keep the marks of the publisher in their abstracts.
    const { abstract, ...rest } = work;
    const shown: CitedWork =
      abstract === undefined || !abstracts ? rest : { ...rest, abstract: plainText(abstract) };
    return [
      {
        work: shown,
        key,
        keywords,
      },
    ];
  });
  const text =
    format === "csl"
      ? `${JSON.stringify(
          works.map(({ work, key, keywords }) => csl(work, key, keywords)),
          null,
          2,
        )}\n`
      : works
          .map(({ work, key, keywords }) =>
            format === "ris"
              ? ris(work, key, keywords)
              : bibtexEntry(work, key, [
                  ["isbn", work.isbn],
                  ["issn", work.issn],
                  ["keywords", keywords.length === 0 ? undefined : keywords.join(", ")],
                  ["abstract", work.abstract],
                ]),
          )
          .join("\n");
  return { text, count: works.length };
}
