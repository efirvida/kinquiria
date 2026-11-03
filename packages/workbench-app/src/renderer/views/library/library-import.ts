import type { IconName } from "../../ui/Icon";
import type { InboxRow } from "./types";

/*
 * Documents to review (docs/design/mockups/imports-inbox.html and imports-inbox.js): what each row, the dock and the
 * reference editor say about a document. Pure, so the words and the rules are tested without a browser.
 */

export interface InboxCounts {
  readonly waiting: number;
  readonly identified: number;
  readonly unidentified: number;
}

/** What the counts add up: the documents waiting for a library, the identified ones and the rest. */
export function inboxCounts(documents: readonly InboxRow[]): InboxCounts {
  const waiting = documents.filter((document) => document.state === "waiting");
  const identified = waiting.filter((document) => document.outcome === "identified").length;
  return { waiting: waiting.length, identified, unidentified: waiting.length - identified };
}

/** A time as the mockup writes it: `2026-10-25 10:12`, in UTC, so every reader sees the same line. */
export function whenOf(iso: string): string {
  return iso.slice(0, 16).replace("T", " ");
}

/** The last part of a path: the file's own name. */
export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** Authors as the list writes them: one name, two joined with "and", more as the first with "et al.". */
export function authorsText(authors: readonly string[] | undefined): string {
  if (authors === undefined || authors.length === 0) return "";
  if (authors.length === 1) return authors[0] ?? "";
  if (authors.length === 2) return `${authors[0]} and ${authors[1]}`;
  return `${authors[0]} et al.`;
}

/** The title a row shows: what was read, or the file's name when no title could be read. */
export function documentTitle(row: InboxRow): string {
  const title = row.fields.title;
  return title !== undefined && title.trim() !== "" ? title : fileName(row.source);
}

/** The line under the title: authors, year and venue, with what was not read said in words. */
export function documentMeta(row: InboxRow): string {
  const { title, authors, year, container } = row.fields;
  if (title === undefined || title.trim() === "")
    return "No title or DOI could be read from the file.";
  const noAuthor = authors === undefined || authors.length === 0;
  const noYear = year === undefined || year === "";
  const noVenue = container === undefined || container === "";
  if (noAuthor && noYear && noVenue) return "Title only: no author, year or venue read";
  return [
    noAuthor ? "author not read" : authorsText(authors),
    noYear ? "year not read" : year,
    noVenue ? "venue not read" : container,
  ].join(" · ");
}

/** Where it came from: the file (or the .bib file and its entry) and when it was imported. */
export function sourceCell(row: InboxRow): { title: string; meta: string } {
  const when = whenOf(row.importedAt);
  if (row.format === "bibtex")
    return {
      title: fileName(row.source),
      meta: `Entry ${row.entryKey ?? "without a key"} · imported ${when}`,
    };
  return { title: row.source, meta: `Imported ${when}` };
}

/** Where the dock says a document is from: the file, and for a .bib entry its key. */
export function fromOf(row: InboxRow): string {
  return row.format === "bibtex" && row.entryKey !== undefined
    ? `${row.source} · ${row.entryKey}`
    : row.source;
}

/** The outcome in the mockup's words. `detail` is said in words, with the identifier as code. */
export interface OutcomeView {
  readonly label: string;
  readonly icon: IconName;
  readonly on: boolean;
  readonly detail: { readonly lead: string; readonly code?: string; readonly tail?: string };
}

const SCHEME_WORDS: Record<string, string> = { doi: "DOI", isbn: "ISBN", issn: "ISSN", url: "URL" };

/** A URL as the list shows it: without its scheme. */
const shortUrl = (value: string): string => value.replace(/^https?:\/\//, "");

export function outcomeOf(row: InboxRow): OutcomeView {
  const scheme = row.identifiedBy?.scheme ?? "";
  const value =
    row.identifiedBy === undefined
      ? undefined
      : scheme === "url"
        ? shortUrl(row.identifiedBy.value)
        : row.identifiedBy.value;
  switch (row.outcome) {
    case "identified":
      return {
        label: "Identified",
        icon: "check-circle",
        on: true,
        detail:
          value === undefined
            ? { lead: "Found by the record lookup" }
            : { lead: `Found by ${SCHEME_WORDS[scheme] ?? scheme}`, code: value },
      };
    case "from_header":
      return {
        label: "From PDF header",
        icon: "file-text",
        on: true,
        detail:
          value === undefined
            ? { lead: "No DOI in the text" }
            : { lead: "DOI", code: value, tail: "in the text, not resolved" },
      };
    case "from_bib":
      return {
        label: "From the .bib entry",
        icon: "file-text",
        on: true,
        detail: { lead: "Nothing matched by DOI, ISSN, ISBN, URL or title" },
      };
    default:
      return {
        label: "Nothing could be read",
        icon: "file",
        on: false,
        detail: { lead: "The source keeps the file and its name." },
      };
  }
}

/** The entry types a person can choose, as the editor draws them; the stored value is the bibliography's own type. */
export const TYPE_OPTIONS: readonly { readonly label: string; readonly value: string }[] = [
  { label: "Journal article", value: "article" },
  { label: "Book", value: "book" },
  { label: "Book chapter", value: "incollection" },
  { label: "Preprint", value: "preprint" },
  { label: "Conference paper", value: "inproceedings" },
  { label: "Report", value: "techreport" },
  { label: "Unknown", value: "unknown" },
];

/** A stored entry type as its label. A missing type reads as Unknown; a stored type the list does not draw is shown as stored. */
export function kindOf(entryType: string | undefined): string {
  if (entryType === undefined || entryType === "") return "Unknown";
  return TYPE_OPTIONS.find((option) => option.value === entryType)?.label ?? entryType;
}

/** The editor's fields, under the names the editor draws. `venue` is stored as `container`, `type` as `entryType`. */
export const EDIT_FIELDS = [
  "title",
  "authors",
  "year",
  "venue",
  "doi",
  "issn",
  "isbn",
  "url",
  "abstract",
  "keywords",
  "volume",
  "pages",
  "publisher",
  "type",
] as const;
export type EditField = (typeof EDIT_FIELDS)[number];

/** The values the editor opens with, as text. Authors are split by ";" and keywords by ",". */
export function formValues(row: InboxRow): Record<EditField, string> {
  const f = row.fields;
  return {
    title: f.title ?? "",
    authors: (f.authors ?? []).join("; "),
    year: f.year ?? "",
    venue: f.container ?? "",
    doi: f.doi ?? "",
    issn: f.issn ?? "",
    isbn: f.isbn ?? "",
    url: f.url ?? "",
    abstract: f.abstract ?? "",
    keywords: (f.keywords ?? []).join(", "),
    volume: f.volume ?? "",
    pages: f.pages ?? "",
    publisher: f.publisher ?? "",
    type: f.entryType === undefined || f.entryType === "" ? "unknown" : f.entryType,
  };
}

/** The fields the person changed, in the names and shapes `imports.update` takes. An unchanged field is not sent. */
export function editsFrom(
  initial: Record<EditField, string>,
  values: Record<EditField, string>,
): Record<string, string | string[]> {
  const edits: Record<string, string | string[]> = {};
  for (const field of EDIT_FIELDS) {
    if (values[field] === initial[field]) continue;
    switch (field) {
      case "authors":
        edits.authors = values.authors
          .split(";")
          .map((item) => item.trim())
          .filter((item) => item !== "");
        break;
      case "keywords":
        edits.keywords = values.keywords
          .split(",")
          .map((item) => item.trim())
          .filter((item) => item !== "");
        break;
      case "venue":
        edits.container = values.venue;
        break;
      case "type":
        edits.entryType = values.type;
        break;
      default:
        edits[field] = values[field];
    }
  }
  return edits;
}

/**
 * Where a field's value came from. A value the person changed in the editor, or one the server marks typed, is
 * "Typed by you"; a value that was read is "From the file", "From the .bib entry" or "From the record found"; otherwise
 * nothing was read for it.
 */
export function provenanceOf(
  row: InboxRow,
  field: EditField,
  current: string,
  initial: string,
): { state: "typed" | "read" | "none"; label: string } {
  const serverField = field === "venue" ? "container" : field === "type" ? "entryType" : field;
  if (current !== initial || row.typed.includes(serverField))
    return { state: "typed", label: "Typed by you" };
  const hasValue = initial !== "" && !(field === "type" && initial === "unknown");
  if (!hasValue) return { state: "none", label: "Not read" };
  const label =
    row.outcome === "identified"
      ? "From the record found"
      : row.format === "bibtex"
        ? "From the .bib entry"
        : "From the file";
  return { state: "read", label };
}

/** A library's reference to a source: `library:S-0001`, the form the Library shows and links. */
export const promotedRef = (libraryId: string, sourceId: string): string =>
  `${libraryId}:${sourceId}`;

/** A refusal that says a document is already held: the library and the source the record is. */
export function duplicateOf(message: string): { libraryId: string; sourceId: string } | undefined {
  const match = /already in (\S+) as (\S+)/.exec(message);
  return match?.[1] === undefined || match[2] === undefined
    ? undefined
    : { libraryId: match[1], sourceId: match[2] };
}
