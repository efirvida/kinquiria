/**
 * GROBID behind the engine-neutral `PdfStructureProvider` port: a local service, same loopback
 * rule and same `post` seam as `grobidFulltext` and `grobidReferences`. The raw output is GROBID's
 * TEI, read by the `grobid-tei@1` text extractor; the extractor ids are kept so stored libraries
 * open unchanged.
 */

import {
  type GrobidOptions,
  grobidFulltext,
  grobidReferences,
  parseGrobidReferences,
} from "@gentle-science/discovery";
import {
  ASSET_MEDIA_TYPE,
  type PdfEngineAvailability,
  type PdfHeaderResult,
  type PdfReferencesResult,
  type PdfStructureProvider,
  type PdfStructureRaw,
  type PdfStructureResult,
} from "@gentle-science/library";

export interface GrobidProviderOptions {
  readonly baseUrl?: string;
  readonly post?: GrobidOptions["post"];
  /** Let GROBID query Crossref to complete metadata (sends the parsed header and references out). */
  readonly consolidate?: boolean;
}

export class GrobidProvider implements PdfStructureProvider {
  readonly id = "grobid";
  readonly version = "0.9.1";

  constructor(private readonly options: GrobidProviderOptions = {}) {}

  private get transport(): GrobidOptions {
    return {
      ...(this.options.baseUrl ? { baseUrl: this.options.baseUrl } : {}),
      ...(this.options.post ? { post: this.options.post } : {}),
    };
  }

  /** Whether a service answers is only known by asking it to read something, so this does not claim to. */
  async availability(): Promise<PdfEngineAvailability> {
    return { status: "available", detail: "checked when a PDF is read" };
  }

  async structure(pdf: Buffer): Promise<PdfStructureResult> {
    const answer = await grobidFulltext(pdf, {
      ...this.transport,
      ...(this.options.consolidate ? { consolidate: true } : {}),
    });
    if (answer.status !== "ok") return answer;
    return {
      status: "ok",
      raw: {
        bytes: Buffer.from(answer.tei, "utf8"),
        mediaType: ASSET_MEDIA_TYPE.tei,
        extractor: `grobid-${this.version}+processFulltextDocument${answer.consolidated ? "+consolidated" : ""}`,
        consolidated: answer.consolidated,
      },
    };
  }

  async header(pdf: Buffer, structured?: PdfStructureRaw): Promise<PdfHeaderResult> {
    let tei: string;
    if (structured !== undefined) {
      if (structured.mediaType !== ASSET_MEDIA_TYPE.tei) return { status: "unsupported" };
      tei = structured.bytes.toString("utf8");
    } else {
      const answer = await this.structure(pdf);
      if (answer.status !== "ok") return answer;
      tei = answer.raw.bytes.toString("utf8");
    }
    // Restrict the existing non-resolving TEI reader to the header, never reference DOIs.
    const headerXml = tei.match(/<teiHeader[\s>][\s\S]*?<\/teiHeader>/)?.[0];
    const parsed = headerXml ? parseGrobidReferences(`<TEI>${headerXml}</TEI>`)[0] : undefined;
    if (parsed === undefined) return { status: "ok", header: undefined };
    return {
      status: "ok",
      header: {
        ...(parsed.title ? { title: parsed.title } : {}),
        ...(parsed.doi ? { doi: parsed.doi } : {}),
        ...(parsed.authors ? { authors: parsed.authors.split(" and ") } : {}),
        ...(parsed.year ? { year: parsed.year } : {}),
      },
    };
  }

  async references(pdf: Buffer): Promise<PdfReferencesResult> {
    const found = await grobidReferences(pdf, {
      baseUrl: this.options.baseUrl ?? "http://127.0.0.1:8070",
      ...(this.options.post ? { post: this.options.post } : {}),
    });
    return found.status === "ok" ? { status: "ok", references: found.references } : found;
  }
}
