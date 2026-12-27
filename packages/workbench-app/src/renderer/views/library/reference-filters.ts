import type { Methods } from "@kinquiria/workbench-server/protocol";

/*
 * What the references table shows and in which order (docs/design/mockups/library.html): the Filters panel, the columns and
 * the sort, and how each is asked of `library.sources`. Pure, so the rules are tested without a browser.
 */

type Params = Methods["library.sources"]["params"];
export type Sort = NonNullable<Params["sort"]>;
export type SortKey = Sort["by"];

export interface ReferenceFilters {
  readonly from: string;
  readonly to: string;
  readonly text: "" | NonNullable<Params["searchable"]>;
  /** A keyword, a preferred term (`termValue`), `CHOSEN` for all the ones chosen for this project, or nothing. */
  readonly keyword: string;
  /** `library/theme`, or nothing. */
  readonly theme: string;
  readonly reading: "" | NonNullable<Params["reading"]>;
  readonly claims: boolean;
  readonly retracted: boolean;
  readonly notEnriched: boolean;
}

/** The Keyword filter's "Chosen for this project". No keyword is written like this. */
export const CHOSEN = "\u0000chosen";

const TERM = "\u0000term ";
/** The Keyword filter's value for a preferred term: `C-nnnn` of a library. */
export const termValue = ({ libraryId, id }: Term): string => `${TERM}${libraryId}/${id}`;

type Term = NonNullable<Params["terms"]>[number];
/** What the project chose: its keywords by their label, and its preferred terms. */
export interface Chosen {
  readonly keywords: readonly string[];
  readonly terms: readonly Term[];
}

/** The keyword chosen in the panel as it is asked: a term stands for all its variants, a keyword only for itself. */
function keywordParams(keyword: string, chosen: Chosen): Pick<Params, "keywords" | "terms"> {
  if (keyword === "") return {};
  if (keyword === CHOSEN) return { keywords: [...chosen.keywords], terms: [...chosen.terms] };
  if (!keyword.startsWith(TERM)) return { keywords: [keyword] };
  const slash = keyword.lastIndexOf("/");
  return {
    terms: [{ libraryId: keyword.slice(TERM.length, slash), id: keyword.slice(slash + 1) }],
  };
}

export const NO_FILTERS: ReferenceFilters = {
  from: "",
  to: "",
  text: "",
  keyword: "",
  theme: "",
  reading: "",
  claims: false,
  retracted: false,
  notEnriched: false,
};

/** How many filters are set; the two years are one filter. */
export const filterCount = (filters: ReferenceFilters): number =>
  [
    filters.from !== "" || filters.to !== "",
    filters.text !== "",
    filters.keyword !== "",
    filters.theme !== "",
    filters.reading !== "",
    filters.claims,
    filters.retracted,
    filters.notEnriched,
  ].filter(Boolean).length;

const yearIn = (text: string): number | undefined =>
  /^\d{4}$/.test(text.trim()) ? Number(text.trim()) : undefined;

/** The filters as `library.sources` takes them. A year is asked once it has its four digits. */
export function filterParams(
  filters: ReferenceFilters,
  chosen: Chosen,
): Pick<
  Params,
  | "yearFrom"
  | "yearTo"
  | "searchable"
  | "keywords"
  | "terms"
  | "theme"
  | "reading"
  | "usedInClaim"
  | "retracted"
  | "notEnriched"
> {
  const yearFrom = yearIn(filters.from);
  const yearTo = yearIn(filters.to);
  const slash = filters.theme.indexOf("/");
  return {
    ...(yearFrom === undefined ? {} : { yearFrom }),
    ...(yearTo === undefined ? {} : { yearTo }),
    ...(filters.text === "" ? {} : { searchable: filters.text }),
    ...keywordParams(filters.keyword, chosen),
    ...(slash < 0
      ? {}
      : {
          theme: {
            libraryId: filters.theme.slice(0, slash),
            themeId: filters.theme.slice(slash + 1),
          },
        }),
    ...(filters.reading === "" ? {} : { reading: filters.reading }),
    ...(filters.claims ? { usedInClaim: true } : {}),
    ...(filters.retracted ? { retracted: true } : {}),
    ...(filters.notEnriched ? { notEnriched: true } : {}),
  };
}

export type Column = Exclude<SortKey, "title">;
/** The columns after the title, in the table's order, with their widths; `r` are numbers, aligned right. */
export const COLUMNS: readonly {
  readonly id: Column;
  readonly width: number;
  readonly r?: true;
}[] = [
  { id: "author", width: 134 },
  { id: "year", width: 56, r: true },
  { id: "venue", width: 150 },
  { id: "text", width: 136 },
  { id: "library", width: 96 },
  { id: "citedBy", width: 76, r: true },
  { id: "claims", width: 66, r: true },
  { id: "files", width: 56, r: true },
  { id: "added", width: 96 },
];
export const DEFAULT_COLUMNS: readonly Column[] = ["author", "year", "venue", "text"];
/** The title keeps this much at least: a table with more columns scrolls instead of hiding it. */
const TITLE_WIDTH = 260;
export const tableWidth = (shown: readonly Column[]): number =>
  COLUMNS.reduce((sum, { id, width }) => sum + (shown.includes(id) ? width : 0), TITLE_WIDTH);

export const DEFAULT_SORT: Sort = { by: "year", order: "desc" };
/** Asking for the column that is already the order turns it round; numbers and dates start with the largest. */
export function nextSort(current: Sort, by: SortKey): Sort {
  if (by === current.by) return { by, order: current.order === "asc" ? "desc" : "asc" };
  const largest: readonly SortKey[] = ["year", "citedBy", "claims", "files", "added"];
  return { by, order: largest.includes(by) ? "desc" : "asc" };
}

const COLUMNS_KEY = "gs-library-columns";
/** The columns the person chose, kept in this browser as the panel sizes are. */
export function readColumns(): readonly Column[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? "null");
    if (!Array.isArray(stored)) return DEFAULT_COLUMNS;
    return COLUMNS.map(({ id }) => id).filter((id) => stored.includes(id));
  } catch {
    return DEFAULT_COLUMNS;
  }
}
export function storeColumns(columns: readonly Column[]): void {
  try {
    localStorage.setItem(COLUMNS_KEY, JSON.stringify(columns));
  } catch {
    // Without storage the choice lasts until the window closes.
  }
}
