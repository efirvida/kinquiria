/**
 * The port between the library and an engine that reads the structure of a PDF (sections,
 * paragraphs, figures, tables, formulas with their pages and coordinates).
 *
 * The engine's raw output is stored as an asset derived from the PDF, with `extractor` naming the
 * engine and version, and the text extractor registered for its media type turns it into blocks
 * (`text.ts`). Nothing downstream reads an engine's format. Capabilities beyond the structure are
 * optional and a provider that lacks one says `unsupported`; nothing is guessed.
 */

import type { AssetMediaType } from "./records.js";

export type PdfEngineAvailability =
  | { readonly status: "available"; readonly detail?: string }
  | { readonly status: "unavailable"; readonly detail?: string };

/** The engine's output exactly as it is stored: bytes, their media type and the producing engine. */
export interface PdfStructureRaw {
  readonly bytes: Buffer;
  readonly mediaType: AssetMediaType;
  /** Engine, version and mode, for example `grobid-0.9.1+processFulltextDocument`. */
  readonly extractor: string;
  /** True when the engine was allowed to send the parsed header or references to a third party. */
  readonly consolidated?: boolean;
}

export type PdfStructureResult =
  | { readonly status: "ok"; readonly raw: PdfStructureRaw }
  | { readonly status: "unavailable" | "failed"; readonly detail: string };

export interface PdfHeader {
  readonly title?: string;
  readonly doi?: string;
  readonly authors?: readonly string[];
  readonly year?: string;
}

/** A reference as a PDF engine read it, in the shape the library's reference ingestion takes. */
export interface PdfReference {
  readonly position: number;
  readonly key?: string;
  readonly rawText: string;
  readonly doi?: string;
  readonly title?: string;
  readonly authors?: string;
  readonly year?: string;
}

export type PdfHeaderResult =
  | { readonly status: "ok"; readonly header: PdfHeader | undefined }
  | { readonly status: "unsupported" }
  | { readonly status: "unavailable" | "failed"; readonly detail: string };

export type PdfReferencesResult =
  | { readonly status: "ok"; readonly references: readonly PdfReference[] }
  | { readonly status: "unsupported" }
  | { readonly status: "unavailable" | "failed"; readonly detail: string };

export interface PdfStructureProvider {
  readonly id: string;
  readonly version: string;
  availability(): Promise<PdfEngineAvailability>;
  structure(pdf: Buffer): Promise<PdfStructureResult>;
  /**
   * The header of a PDF. `structured` is the output `structure` already produced for these bytes,
   * so a caller that has it does not pay for the engine twice.
   */
  header?(pdf: Buffer, structured?: PdfStructureRaw): Promise<PdfHeaderResult>;
  references?(pdf: Buffer): Promise<PdfReferencesResult>;
}
