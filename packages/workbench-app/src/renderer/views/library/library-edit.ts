import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/runtime-macro";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";
import type { EditField } from "./library-import";
import type { SourceDetail } from "./types";

/*
 * Editing a reference already in a library (ADR-0057; docs/design/mockups/reference-editor.js, library.html `#ref-edit`).
 * What the editor loads, which fields it sends, how a field is marked and how a refusal reads. Pure, so the rules are
 * tested without a browser.
 */

export type EditParams = Methods["library.source.edit"]["params"];
type Fields = EditParams["fields"];
type Clearable = NonNullable<EditParams["clear"]>[number];

/** The editor's field names as the server names them (`venue` is `container`, `type` is `entryType`). */
const SERVER_NAME: Readonly<Record<EditField, string>> = {
  title: "title",
  authors: "authors",
  year: "year",
  venue: "container",
  doi: "doi",
  issn: "issn",
  isbn: "isbn",
  url: "url",
  abstract: "abstract",
  keywords: "keywords",
  volume: "volume",
  pages: "pages",
  publisher: "publisher",
  type: "entryType",
};

/** The fields a person can clear. The title is kept (a reference never loses it) and keywords only grow (ADR-0011). */
export const CLEARABLE: readonly EditField[] = [
  "authors",
  "year",
  "venue",
  "doi",
  "issn",
  "isbn",
  "url",
  "abstract",
  "volume",
  "pages",
  "publisher",
  "type",
];

/*
 * Use the selected text (the editor inline in the reader's dock, docs/design/mockups/reader.html): the passage the person
 * selected in the PDF goes into a field in one click, the same as copy and paste. A single-value field takes it in
 * place of what it holds; the abstract and the keywords add it to what they hold.
 */

/** A passage of the PDF as a field takes it: its lines run together, with single spaces. */
export const cleanSelection = (text: string): string => text.replace(/\s+/g, " ").trim();

/** The fields a passage of the PDF can fill. */
export const SELECTION_FIELDS: readonly EditField[] = [
  "title",
  "authors",
  "year",
  "venue",
  "doi",
  "abstract",
  "keywords",
];

/** The fields that add the passage to what they hold; the others are replaced by it. */
const ADDING: readonly EditField[] = ["abstract", "keywords"];

/** What the field holds after the passage is used in it. An empty passage changes nothing. */
export function applySelection(field: EditField, current: string, passage: string): string {
  const picked = cleanSelection(passage);
  if (picked === "") return current;
  if (!ADDING.includes(field) || current.trim() === "") return picked;
  return `${current.trim()}${field === "keywords" ? ", " : " "}${picked}`;
}

/** The accessible name of the button that puts the passage in a field. */
export const selectionLabel = (label: string): string =>
  i18n._(msg`Use the selected text as ${{ label }}`);

/** What the editor shows for a field the person has not changed: the reference as `library.source` reads it. */
export function loadedValues(detail: SourceDetail): Record<EditField, string> {
  const { metadata } = detail;
  const identifier = (scheme: string) =>
    metadata.identifiers.find((entry) => entry.scheme === scheme)?.value ?? "";
  return {
    title: metadata.title,
    authors: metadata.authors.join("; "),
    year: metadata.year === undefined ? "" : String(metadata.year),
    venue: metadata.venue ?? "",
    doi: identifier("doi"),
    issn: metadata.issn ?? identifier("issn"),
    isbn: identifier("isbn"),
    url: identifier("url"),
    abstract: metadata.abstract ?? "",
    // The keyword field adds: it starts empty and the keywords the reference has are drawn beside it.
    keywords: "",
    volume: metadata.volume ?? "",
    pages: metadata.pages ?? "",
    publisher: metadata.publisher ?? "",
    type:
      metadata.entryType === undefined || metadata.entryType === ""
        ? "unknown"
        : metadata.entryType,
  };
}

/** The terms of the keyword field: separated by commas or semicolons, trimmed, none empty (as keyword-suggest.ts reads them). */
const termsOf = (text: string): string[] =>
  text
    .split(/[,;]/)
    .map((term) => term.trim())
    .filter((term) => term !== "");

/** The fields the server says a person typed, as the editor's field names. */
export function typedFields(detail: SourceDetail): ReadonlySet<EditField> {
  const typed = new Set<EditField>();
  const names = new Set<string>(detail.metadata.typed?.fields ?? []);
  for (const [field, server] of Object.entries(SERVER_NAME) as [EditField, string][])
    if (names.has(server)) typed.add(field);
  return typed;
}

/** The keywords typed in the field that the reference does not already have, in the order typed, once each. */
export function addedKeywords(held: readonly string[], text: string): string[] {
  const have = new Set(held.map((word) => word.trim().toLowerCase()));
  const added: string[] = [];
  for (const term of termsOf(text)) {
    const key = term.toLowerCase();
    if (have.has(key)) continue;
    have.add(key);
    added.push(term);
  }
  return added;
}

/** Whether there is anything to send: a field changed or cleared, or a keyword added. */
export function hasChanges(plan: { fields: object; clear: readonly string[] }): boolean {
  return Object.keys(plan.fields).length > 0 || plan.clear.length > 0;
}

/**
 * The request's body for what the person did: only the fields whose value differs from what was loaded, the fields
 * the person cleared (a field emptied by hand is not a clear and changes nothing: the server refuses an empty
 * value), and the keywords that are new.
 */
export function planEdit(
  loaded: Readonly<Record<EditField, string>>,
  current: Readonly<Record<EditField, string>>,
  cleared: ReadonlySet<EditField>,
  held: readonly string[],
): { fields: Fields; clear: Clearable[] } {
  const fields: Record<string, string | string[]> = {};
  const clear: Clearable[] = [];
  for (const field of Object.keys(SERVER_NAME) as EditField[]) {
    if (field === "keywords") {
      const added = addedKeywords(held, current.keywords);
      if (added.length > 0) fields.keywords = added;
      continue;
    }
    if (cleared.has(field)) {
      if (CLEARABLE.includes(field) && loaded[field] !== "")
        clear.push(SERVER_NAME[field] as Clearable);
      continue;
    }
    const value = current[field];
    if (value === loaded[field] || value.trim() === "") continue;
    fields[SERVER_NAME[field] as string] =
      field === "authors"
        ? value
            .split(";")
            .map((name) => name.trim())
            .filter((name) => name !== "")
        : value;
  }
  return { fields: fields as Fields, clear };
}

/** How a field is marked beside its control. */
export interface Mark {
  readonly state: "typed" | "read" | "none" | "cleared" | "kept";
  readonly label: string;
}

/**
 * The mark of a field (the mockup's `paint`): a field being cleared says so; a field the person changed, or the server
 * marks typed, is Typed by you; one with a value is From the record; one with none was Not read. A field emptied by
 * hand without Clear is not changed, and says so.
 */
export function markOf(
  field: EditField,
  loaded: string,
  current: string,
  cleared: boolean,
  typed: boolean,
): Mark {
  if (cleared) return { state: "cleared", label: i18n._(msg`Cleared when you save`) };
  if (field === "keywords")
    return current.trim() === ""
      ? { state: "read", label: i18n._(msg`From the record`) }
      : { state: "typed", label: i18n._(msg`Typed by you`) };
  if (current !== loaded)
    return current.trim() === ""
      ? { state: "kept", label: i18n._(msg`Not changed: use Clear to remove it`) }
      : { state: "typed", label: i18n._(msg`Typed by you`) };
  if (typed) return { state: "typed", label: i18n._(msg`Typed by you`) };
  if (loaded !== "" && !(field === "type" && loaded === "unknown"))
    return { state: "read", label: i18n._(msg`From the record`) };
  return { state: "none", label: i18n._(msg`Not read`) };
}

/**
 * The keyword a held-keyword refusal names. The server states the keyword's normal form (`meshe`); the person typed
 * `meshes`, so the term typed that begins with the form is shown, and the form itself when none does.
 */
export function heldKeywordLabel(form: string, typed: readonly string[]): string {
  const key = form.toLowerCase();
  return typed.find((term) => term.toLowerCase().startsWith(key)) ?? form;
}

/** What a refusal of `library.source.edit` says, in the mockup's words. */
export type EditRefusal =
  | {
      readonly kind: "duplicate";
      readonly field: "DOI" | "ISBN";
      readonly value: string;
      readonly library: string;
      readonly ref: string;
    }
  | { readonly kind: "keyword"; readonly keyword: string }
  | { readonly kind: "read_only"; readonly message: string }
  | { readonly kind: "other"; readonly message: string };

/** `DOI <value> already belongs to <library> as <ref>`, the message `library.source.edit` gives for a duplicate. */
const DUPLICATE = /^(DOI|ISBN) (\S+) already belongs to (.+) as (\S+)$/;
/** `"<form>" already exists in library <id>; …`, the message for a keyword the library already holds. */
const HELD_KEYWORD = /^"(.+?)" already exists in library /;

/** The refusal for a failed edit: its code decides the kind, the message supplies the names. */
export function refusalFrom(code: string | undefined, message: string): EditRefusal {
  if (code === "read_only_library") return { kind: "read_only", message };
  if (code === "duplicate") {
    const match = DUPLICATE.exec(message);
    if (match !== null) {
      const [, field = "", value = "", library = "", ref = ""] = match;
      return { kind: "duplicate", field: field === "DOI" ? "DOI" : "ISBN", value, library, ref };
    }
  }
  if (code === "duplicate_keyword") {
    const match = HELD_KEYWORD.exec(message);
    return { kind: "keyword", keyword: match?.[1] ?? message };
  }
  return { kind: "other", message };
}
