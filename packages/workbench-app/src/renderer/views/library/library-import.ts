import { msg } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
import type { IconName } from "../../ui/Icon";
import type { Tone } from "../../ui/StatusLabel";
import type { FoundWork } from "./TitleMatch";
import type { InboxRow } from "./types";

/*
 * Documents to review (docs/design/mockups/imports-inbox.html and imports-inbox.js): what each row, the dock and the
 * reference editor say about a document. Pure, so the words and the rules are tested without a browser.
 */

/** What a waiting document needs before it goes into a library. */
export type Readiness = "ready" | "confirm" | "incomplete";
export type InboxCounts = Readonly<Record<Readiness | "waiting", number>>;

/**
 * Ready: a source knows the work, or the person said what it is. To confirm: a library may have the work already, or works
 * with a title like it were found. Incomplete:
 * what was read is all that is known, and the person may type the rest. An entry of a file of references is what its author
 * wrote: with its title, authors and year it can be cited, and no source was asked about it.
 */
export function readiness(row: InboxRow): Readiness {
  // Taken out of a library: it goes back as the reference it was, whatever another library holds.
  if (row.excludedFrom !== undefined) return "ready";
  if (row.heldBy !== undefined || row.candidates !== undefined) return "confirm";
  // Said to be another work than the one it looked like.
  if (row.apart !== undefined || row.settled?.answer === "new") return "ready";
  if (row.outcome === "identified") return "ready";
  return (row.typed.length > 0 || isEntry(row)) && canBeCited(row) ? "ready" : "incomplete";
}

/** It comes from a file of references, and not from a PDF. */
export const isEntry = ({ format }: InboxRow): boolean => format !== "pdf";

/** It has its title, its authors and its year. */
const canBeCited = ({ fields }: InboxRow): boolean =>
  (fields.title ?? "") !== "" && (fields.year ?? "") !== "" && (fields.authors ?? []).length > 0;

/** How many documents wait for a library, in all and of each kind. */
export function inboxCounts(documents: readonly InboxRow[]): InboxCounts {
  const waiting = documents.filter((document) => document.state === "waiting");
  const of = (kind: Readiness) => waiting.filter((row) => readiness(row) === kind).length;
  return {
    waiting: waiting.length,
    ready: of("ready"),
    confirm: of("confirm"),
    incomplete: of("incomplete"),
  };
}

/** The documents that can go into one library together: ready, and never taken out of a library before. */
export const readyAtOnce = (documents: readonly InboxRow[]): readonly InboxRow[] =>
  documents.filter(
    (row) =>
      row.state === "waiting" && readiness(row) === "ready" && row.excludedFrom === undefined,
  );

/** Those that several can add together: what has to be confirmed is looked at one by one. */
export const addedTogether = (documents: readonly InboxRow[]): readonly InboxRow[] =>
  documents.filter((row) => row.state === "waiting" && readiness(row) !== "confirm");

/** Those that bring a PDF or notes to a reference of the same DOI. A shared ISBN or title is looked at one by one. */
export const joinedTogether = (documents: readonly InboxRow[]): readonly InboxRow[] =>
  documents.filter(
    ({ state, heldBy }) =>
      state === "waiting" &&
      heldBy?.scheme === "doi" &&
      (heldBy.lacksPdf || heldBy.takesNotes) === true,
  );

/** The workbench itself acts as `app:workbench`; any other actor is named as it is recorded. */
export const whoIs = (actor: string): string =>
  actor === "app:workbench" ? i18n._(msg`you`) : actor;

/** The last part of a path: the file's own name. */
export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** Authors as the list writes them: one name, two joined with "and", more as the first with "et al.". */
export function authorsText(names: readonly string[] | undefined): string {
  // The braces with which BibTeX keeps a name together are not part of it.
  const authors = names?.map((name) => name.replace(/[{}]/g, ""));
  if (authors === undefined || authors.length === 0) return "";
  if (authors.length === 1) return authors[0] ?? "";
  const [first = "", second = ""] = authors;
  return authors.length === 2
    ? i18n._(msg`${{ first }} and ${{ second }}`)
    : i18n._(msg`${{ first }} et al.`);
}

/** The title a row shows: what was read; without one, the key of the entry, or the name of the PDF. */
export function documentTitle(row: InboxRow): string {
  const title = row.fields.title;
  return title !== undefined && title.trim() !== ""
    ? title
    : (row.entryKey ?? fileName(row.source));
}

/**
 * The line under the title: authors, year and venue, with what was not read said in words. An entry of a .bib was read
 * whole: a book has no venue, and nothing is missing there.
 */
export function documentMeta(row: InboxRow): string {
  const { title, authors, year, container } = row.fields;
  if (title === undefined || title.trim() === "")
    return row.entryKey === undefined
      ? i18n._(msg`No title or DOI could be read from the file.`)
      : i18n._(msg`This entry has no title.`);
  const noAuthor = authors === undefined || authors.length === 0;
  const noYear = year === undefined || year === "";
  const noVenue = container === undefined || container === "";
  if (noAuthor && noYear && noVenue) return i18n._(msg`Title only: no author, year or venue read`);
  return [
    noAuthor ? i18n._(msg`author not read`) : authorsText(authors),
    noYear ? i18n._(msg`year not read`) : year,
    ...(noVenue ? (row.entryKey === undefined ? [i18n._(msg`venue not read`)] : []) : [container]),
  ].join(" · ");
}

/** Where the dock says a document is from: the file, and for a .bib entry its key. */
export function fromOf(row: InboxRow): string {
  return row.format === "bibtex" && row.entryKey !== undefined
    ? `${row.source} · ${row.entryKey}`
    : row.source;
}

/** The state of a waiting document, in a word and why. `library` names a library by its id. */
export function stateOf(
  row: InboxRow,
  library: (id: string) => string,
): { readonly label: string; readonly icon: IconName; readonly tone: Tone; readonly why: string } {
  const kind = readiness(row);
  if (kind === "confirm" && row.heldBy !== undefined) {
    const name = library(row.heldBy.qualifiedRef.split(":")[0] ?? "");
    const { scheme: likeness } = row.heldBy;
    const scheme = likeness.toUpperCase();
    return {
      label: i18n._(msg`Already in a library?`),
      icon: "alert",
      tone: "warn",
      why:
        likeness === "title"
          ? i18n._(msg`Same title in ${{ name }}`)
          : likeness === "authors"
            ? i18n._(msg`Same authors and year in ${{ name }}`)
            : i18n._(msg`Same ${{ scheme }} in ${{ name }}`),
    };
  }
  if (kind === "confirm") {
    const count = row.candidates?.length ?? 0;
    return {
      label: count === 1 ? i18n._(msg`Is it this work?`) : i18n._(msg`Which work is it?`),
      icon: "help-circle",
      tone: "warn",
      why:
        count === 1
          ? i18n._(msg`Found by title only`)
          : i18n._(msg`${{ count }} works could be this file`),
    };
  }
  if (kind === "incomplete")
    return {
      label: i18n._(msg`Incomplete`),
      icon: "minus-circle",
      tone: "off",
      why:
        row.settled?.answer === "none"
          ? i18n._(msg`You rejected the match`)
          : row.outcome === "nothing"
            ? i18n._(msg`Nothing could be read`)
            : isEntry(row)
              ? i18n._(msg`Its entry lacks something`)
              : (row.fields.doi ?? "") !== ""
                ? i18n._(msg`DOI not found in the sources`)
                : i18n._(msg`Not found in the sources`),
    };
  return {
    label: i18n._(msg`Ready`),
    icon: "check-circle",
    tone: "on",
    why: readyBecause(row, library),
  };
}

function readyBecause(row: InboxRow, library: (id: string) => string): string {
  if (row.excludedFrom !== undefined) {
    const name = library(row.excludedFrom.libraryId);
    return i18n._(msg`Excluded from ${{ name }} before`);
  }
  if (row.apart !== undefined) return i18n._(msg`A different work, says you`);
  if (row.settled?.answer === "work") return i18n._(msg`Confirmed by you`);
  if (row.settled?.answer === "new") return i18n._(msg`Settled by you`);
  if (row.outcome !== "identified")
    return row.typed.length > 0 ? i18n._(msg`Typed by you`) : i18n._(msg`Complete in its file`);
  const by = row.identifiedBy?.scheme;
  if (by === "url") return i18n._(msg`Found by its page`);
  if (by === undefined) return i18n._(msg`Found in the sources`);
  const scheme = by.toUpperCase();
  return i18n._(msg`Found by ${{ scheme }}`);
}

/** The entry types a person can choose, as the editor draws them; the stored value is the bibliography's own type. */
export const typeOptions = (): readonly { readonly label: string; readonly value: string }[] => [
  { label: i18n._(msg`Journal article`), value: "article" },
  { label: i18n._(msg`Book`), value: "book" },
  { label: i18n._(msg`Book chapter`), value: "incollection" },
  { label: i18n._(msg`Preprint`), value: "preprint" },
  { label: i18n._(msg`Conference paper`), value: "inproceedings" },
  { label: i18n._(msg`Report`), value: "techreport" },
  { label: i18n._(msg`Unknown`), value: "unknown" },
];

/** A stored entry type as its label. A missing type reads as Unknown; a stored type the list does not draw is shown as stored. */
export function kindOf(entryType: string | undefined): string {
  // `document` is what the import of a folder writes for a file whose kind nobody knows; the registries name an article
  // in their own two ways.
  const value =
    entryType === undefined || entryType === "" || entryType === "document"
      ? "unknown"
      : entryType === "journal-article" || entryType === "article-journal"
        ? "article"
        : entryType;
  return typeOptions().find((option) => option.value === value)?.label ?? value;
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
    return { state: "typed", label: i18n._(msg`Typed by you`) };
  const hasValue = initial !== "" && !(field === "type" && initial === "unknown");
  if (!hasValue) return { state: "none", label: i18n._(msg`Not read`) };
  const label =
    row.outcome === "identified"
      ? i18n._(msg`From the record found`)
      : row.format === "bibtex"
        ? i18n._(msg`From the .bib entry`)
        : i18n._(msg`From the file`);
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

/** The works found by the title of a document, with what they have in common with what was read from it. */
export const worksFound = ({ candidates = [], fields }: InboxRow): readonly FoundWork[] =>
  candidates.map(({ container, ...work }) => ({
    ...work,
    venue: container,
    sameTitle:
      fields.title === undefined
        ? undefined
        : fields.title.trim().toLowerCase() === work.title.trim().toLowerCase(),
  }));
