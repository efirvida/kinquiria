/**
 * Ingestion boundary — ADR-0005.
 *
 * Every route (BibTeX, RIS, CSL-JSON, a recorded provider response, references
 * extracted from a document) produces these records and nothing else. An
 * adapter's job ends here: it keeps the raw text, the declared values and the
 * problems it found; it never resolves identity, never normalizes silently and
 * never throws on bad input.
 */

import { contentHash } from "@kinquiria/core/content-hash";
import { abstractText, mended, plainText } from "./plain-text.js";
import type { DescriptorFields, ImportFormat } from "./records.js";

/** The version of each adapter's parsing rules. A change means a new value. */
export const ADAPTER_VERSION = {
  bibtex: "adapter.bibtex.v3",
  ris: "adapter.ris.v2",
  cslJson: "adapter.csl-json.v2",
  providerJson: "adapter.provider-json.v2",
  providerAtom: "adapter.provider-atom.v2",
  providerXml: "adapter.provider-xml.v2",
  extractedReferences: "adapter.extracted-references.v2",
} as const;

/**
 * The values one entry declares, before normalization. Field names are the
 * library's, so the resolver reads one vocabulary regardless of the format.
 */
export interface IngestedFields extends DescriptorFields {
  readonly title?: string;
  /** Declared author order, exactly as written. */
  readonly authors?: readonly string[];
  readonly year?: string;
  /** Journal, book title or container the version appeared in. */
  readonly container?: string;
  readonly doi?: string;
  readonly arxiv?: string;
  readonly isbn?: string;
  /** An OpenAlex work id (W…): an identifier, never the article's address (ADR-0028). */
  readonly openalex?: string;
  readonly url?: string;
  readonly keywords?: readonly string[];
  readonly abstract?: string;
  readonly volume?: string;
  readonly pages?: string;
  readonly publisher?: string;
  /** The format's own entry type, for example `article` or `inproceedings`. */
  readonly entryType?: string;
  /** A provider's own record id, when the payload declares one. */
  readonly providerId?: string;
  /** A single declared ORCID, when the source states exactly one. */
  readonly orcid?: string;
  /** Per-author details aligned with `authors` by index: a provider's ORCID and affiliations. */
  readonly authorDetails?: readonly (AuthorDetail | undefined)[];
}

/** What a provider says about one author of a work, beside the name. */
export interface AuthorDetail {
  readonly orcid?: string;
  /** The number OpenAlex gives the author (A…). It joins and splits people by itself, so it is only a hint (ADR-0011). */
  readonly openalex?: string;
  readonly affiliations?: readonly {
    readonly name: string;
    readonly ror?: string;
    readonly country?: string;
  }[];
}

/** One entry as the adapter read it. `key` is an import-scoped alias, nothing more. */
export interface IngestedEntry {
  /** 0-based position within this import; part of the replay key. */
  readonly position: number;
  readonly key?: string;
  /** The exact source text of the entry. */
  readonly raw: string;
  /** sha256 of `raw`. */
  readonly rawHash: string;
  readonly fields: IngestedFields;
  /** Adapter-level notes about this entry: missing title, bad field, and so on. */
  readonly problems: readonly string[];
}

/** What a provider response reported, so a coverage limitation stays visible. */
export interface ProviderCoverage {
  /** How many records the payload returned. Zero is a coverage fact, not "no citations". */
  readonly returned: number;
}

/** The whole import. `problems` holds failures that are not tied to one entry. */
export interface IngestResult {
  readonly format: ImportFormat;
  readonly adapterVersion: string;
  readonly inputName?: string;
  /** The provider whose recorded response was read, when the route is a provider. */
  readonly provider?: string;
  /** Present for provider routes: what the payload actually returned. */
  readonly coverage?: ProviderCoverage;
  /** sha256 of the payload exactly as imported. */
  readonly payloadHash: string;
  readonly entries: readonly IngestedEntry[];
  readonly problems: readonly string[];
}

/** sha256 of a UTF-8 payload, `sha256:<64 hex>`. */
export function hashText(text: string): string {
  return contentHash(text);
}

/** Split a declared author string and keep the declared order. Empty parts drop. */
export function splitAuthors(raw: string, separator: RegExp | string): readonly string[] {
  return raw
    .split(separator)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** Split a declared keyword list on `;` or `,`, keeping the original wording. */
export function splitKeywords(raw: string): readonly string[] {
  return raw
    .split(/[;,]/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** The entry-level problems every adapter reports the same way. */
export function entryProblems(key: string | undefined, title: string | undefined): string[] {
  const problems: string[] = [];
  if (key === undefined) problems.push("entry has no citation key");
  if (title === undefined) problems.push("entry has no title");
  return problems;
}

/** What a source writes for people to read, and may write with marks. */
const WORDS: ReadonlySet<string> = new Set(["title", "abstract", "container"]);

/** Drop `undefined` values so a mapped field object holds only declared data, and take the marks out of its words. */
export function compactFields(fields: Record<string, unknown>): IngestedFields {
  const compact: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(mended(fields))) {
    if (value !== undefined && value !== "" && !(Array.isArray(value) && value.length === 0)) {
      compact[name] =
        typeof value !== "string" || !WORDS.has(name)
          ? value
          : name === "abstract"
            ? abstractText(value)
            : plainText(value);
    }
  }
  return compact as IngestedFields;
}
