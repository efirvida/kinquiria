/** What the parts of the library service share. */

import type { HttpClient } from "@kinquiria/discovery";
import {
  type InboxField,
  type LibraryCatalog,
  type LibraryLocation,
  normalizeIdentifier,
} from "@kinquiria/library";
import type { EmbeddingSupport } from "./embedding-tasks.js";
import { InvalidParams, MethodError, refusal } from "./errors.js";

export const IMPORT_ACTOR = "app:workbench";

export const isHttpUrl = (text: string): boolean => {
  try {
    return ["http:", "https:"].includes(new URL(text).protocol);
  } catch {
    return false;
  }
};

/** The identifiers that name one work and so refuse a second record of it (T62). */
export const IDENTIFIER_SCHEMES = ["doi", "isbn"] as const;

/** What another part refused, in its words; when it gave none, the sentence of this place. */
export const refused = (
  problems: readonly string[] | undefined,
  otherwise: MethodError,
): MethodError => {
  const said = problems?.join("; ") ?? "";
  return said === "" ? otherwise : new MethodError("rejected", said);
};

export type IdentifierScheme = (typeof IDENTIFIER_SCHEMES)[number];

/** Who has an identifier already: a reference of a library, or a document that waits (`waiting`) in Documents to review. */
export interface IdentifierHolder {
  readonly label: string;
  readonly ref: string;
  readonly waiting: boolean;
}

/** One work, one record: the refusal that names who holds the identifier. */
export const alreadyBelongs = (
  scheme: IdentifierScheme,
  value: string,
  holder: IdentifierHolder,
): MethodError => {
  const identifier = { scheme: scheme.toUpperCase(), value, ref: holder.ref };
  return holder.waiting
    ? refusal(
        "duplicate",
        "{scheme} {value} already belongs to Documents to review as {ref}",
        identifier,
      )
    : refusal("duplicate", "{scheme} {value} already belongs to {library} as {ref}", {
        ...identifier,
        library: holder.label,
      });
};

/** An identifier as the library compares it: normalized when it is valid, else as typed. */
export const identifierKey = (scheme: IdentifierScheme, raw: string): string =>
  normalizeIdentifier(scheme, raw)?.value ?? raw.trim();

/**
 * The values a person typed, checked and normalized. An empty value clears the field (`null`), except
 * the title, which a document cannot lose. A refusal is an invalid parameter: nothing is written.
 */
export function validateInboxEdits(
  fields: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const edits: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    const text = typeof value === "string" ? value.trim() : "";
    switch (name as InboxField) {
      case "title":
        if (text === "") throw new InvalidParams("title must not be empty");
        edits.title = text;
        break;
      case "authors":
      case "keywords": {
        const items = (value as readonly string[])
          .map((item) => item.trim())
          .filter((item) => item !== "");
        edits[name] = items.length > 0 ? items : null;
        break;
      }
      case "year":
        if (text !== "" && !/^\d{4}$/.test(text))
          throw new InvalidParams("year must be four digits");
        edits.year = text === "" ? null : text;
        break;
      case "doi":
      case "isbn":
      case "issn": {
        if (text === "") {
          edits[name] = null;
          break;
        }
        const normal = normalizeIdentifier(name as "doi" | "isbn" | "issn", text);
        if (normal === undefined)
          throw new InvalidParams(`${name} is not a valid ${name.toUpperCase()}`);
        edits[name] = normal.value;
        break;
      }
      case "url":
        if (text !== "" && !isHttpUrl(text))
          throw new InvalidParams("url must be an http or https address");
        edits.url = text === "" ? null : text;
        break;
      default:
        edits[name] = text === "" ? null : text;
    }
  }
  return edits;
}

export interface LibraryServiceOptions {
  readonly projectDir: string;
  readonly registry: string;
  readonly defaultLibraryRoot: string;
  /** Where a library made here lives: one folder for every project, so a library can be reused. */
  readonly libraryHome: string;
  readonly now: () => Date;
  readonly changed: (libraryId: string) => void;
  /** The embedding model and runtime, for the search index's vectors. Absent: no model, no runtime. */
  readonly embedding?: EmbeddingSupport;
  /** The client a metadata-provider lookup goes through. Absent: no request leaves the process. */
  readonly http?: HttpClient;
  /** Documents to review are in a library now, or were discarded: what came with them goes too. */
  readonly left?: (documentIds: readonly string[]) => Promise<void>;
  /** How many notes, marks and collections come with a document that waits. */
  readonly comesWith?: (
    documentId: string,
  ) => { notes: number; marks: number; collections: string[][] } | undefined;
}

export interface Opened {
  readonly location: LibraryLocation & { readonly root: string };
  readonly catalog: LibraryCatalog;
}

export const usable = (location: LibraryLocation): location is LibraryLocation & { root: string } =>
  location.root !== undefined && (location.status === "ok" || location.status === "unnamed");
