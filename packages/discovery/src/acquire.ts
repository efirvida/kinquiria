/**
 * Full-text acquisition — ADR-0010 decisions 4 to 7.
 *
 * For one work, try lawful locations in order and store what comes back by content hash. Every
 * attempt is reported. A response is accepted by what its bytes are, never by what the server
 * says they are: a PDF must start with `%PDF-`, and a landing page or login wall is never stored
 * as the article. Only open locations are asked: addresses the metadata already gives, arXiv,
 * Unpaywall (when a contact email is configured), Europe PMC (which serves JATS) and the PDF a
 * DOI landing page advertises in its own metadata. The client says what it is; it does not pose as
 * a browser or get past access controls.
 */

import {
  ASSET_MEDIA_TYPE,
  type AssetMediaType,
  detectMediaType,
  MAX_ASSET_BYTES,
  storeAsset,
} from "@gentle-science/library";
import { BudgetExceededError, type HttpClient, type HttpResponse } from "./http.js";

export interface FullTextCandidate {
  readonly doi?: string;
  readonly arxiv?: string;
  /** Open-access addresses the metadata already gave (OpenAlex, Semantic Scholar, arXiv entry). */
  readonly pdfUrls?: readonly string[];
}

export type AttemptSource = "metadata" | "arxiv" | "unpaywall" | "europepmc" | "landing-page";
export type AttemptOutcome =
  | "stored"
  | "not_pdf"
  | "not_jats"
  | "http_error"
  | "too_large"
  | "skipped"
  | "no_location"
  | "error";

export interface FullTextAttempt {
  readonly source: AttemptSource;
  readonly url: string;
  readonly outcome: AttemptOutcome;
  readonly detail?: string;
}

export interface AcquiredAsset {
  readonly byteHash: string;
  readonly mediaType: AssetMediaType;
  readonly bytes: number;
  readonly retrievedFrom: string;
  readonly retrievedAt: string;
  /** False when these exact bytes were already stored. */
  readonly created: boolean;
}

export interface FullTextResult {
  readonly status: "stored" | "not_found" | "budget_exhausted";
  readonly asset?: AcquiredAsset;
  readonly attempts: readonly FullTextAttempt[];
}

interface Step {
  readonly source: AttemptSource;
  readonly url: string;
  readonly expect: "pdf" | "jats";
}

const isHttp = (url: string) => /^https?:\/\//i.test(url);
const EUROPEPMC = "https://www.ebi.ac.uk/europepmc/webservices/rest";

async function text(http: HttpClient, url: string): Promise<HttpResponse> {
  return http.get(url);
}

/** Acquire the best open full text for a work, or say why none was found. */
export async function acquireFullText(input: {
  readonly candidate: FullTextCandidate;
  readonly libraryRoot: string;
  readonly http: HttpClient;
  readonly contactEmail?: string;
  readonly now?: () => Date;
  readonly signal?: AbortSignal;
}): Promise<FullTextResult> {
  const { candidate, http } = input;
  const attempts: FullTextAttempt[] = [];
  const getBytes = http.getBytes?.bind(http);
  if (getBytes === undefined) throw new Error("the HTTP client cannot fetch binary content");
  const tried = new Set<string>();
  const doi = candidate.doi?.trim();

  const attempt = async (step: Step): Promise<FullTextResult | undefined> => {
    if (tried.has(step.url)) return undefined;
    tried.add(step.url);
    if (!isHttp(step.url)) {
      attempts.push({
        source: step.source,
        url: step.url,
        outcome: "skipped",
        detail: "not an http(s) address",
      });
      return undefined;
    }
    input.signal?.throwIfAborted();
    let response: HttpResponse;
    try {
      response = await getBytes(step.url, input.signal ? { signal: input.signal } : undefined);
    } catch (error) {
      if (error instanceof BudgetExceededError) return { status: "budget_exhausted", attempts };
      attempts.push({
        source: step.source,
        url: step.url,
        outcome: "error",
        detail: (error as Error).message,
      });
      return undefined;
    }
    if (response.status < 200 || response.status >= 300) {
      attempts.push({
        source: step.source,
        url: step.url,
        outcome: "http_error",
        detail: `HTTP ${response.status}`,
      });
      return undefined;
    }
    const bytes = response.bytes ?? new Uint8Array();
    if (bytes.byteLength > MAX_ASSET_BYTES) {
      attempts.push({
        source: step.source,
        url: step.url,
        outcome: "too_large",
        detail: `${bytes.byteLength} bytes`,
      });
      return undefined;
    }
    const detected = detectMediaType(bytes);
    const wanted = step.expect === "pdf" ? ASSET_MEDIA_TYPE.pdf : ASSET_MEDIA_TYPE.jats;
    if (detected !== wanted) {
      attempts.push({
        source: step.source,
        url: step.url,
        outcome: step.expect === "pdf" ? "not_pdf" : "not_jats",
        detail: `the bytes are ${detected}`,
      });
      return undefined;
    }
    const stored = storeAsset(input.libraryRoot, bytes);
    attempts.push({ source: step.source, url: step.url, outcome: "stored" });
    return {
      status: "stored",
      attempts,
      asset: {
        byteHash: stored.byteHash,
        mediaType: detected,
        bytes: stored.bytes,
        retrievedFrom: step.url,
        retrievedAt: (input.now ?? (() => new Date()))().toISOString(),
        created: stored.created,
      },
    };
  };

  // Resolvers that need a JSON or HTML answer first. A spent budget ends the whole acquisition.
  const lookup = async (
    source: AttemptSource,
    url: string,
  ): Promise<{ response?: HttpResponse; stop?: FullTextResult }> => {
    try {
      const response = await text(http, url);
      if (response.status < 200 || response.status >= 300) {
        attempts.push({ source, url, outcome: "http_error", detail: `HTTP ${response.status}` });
        return {};
      }
      return { response };
    } catch (error) {
      if (error instanceof BudgetExceededError)
        return { stop: { status: "budget_exhausted", attempts } };
      attempts.push({ source, url, outcome: "error", detail: (error as Error).message });
      return {};
    }
  };

  const finish = (result: FullTextResult | undefined) => result;

  for (const url of candidate.pdfUrls ?? []) {
    const done = finish(await attempt({ source: "metadata", url, expect: "pdf" }));
    if (done) return done;
  }
  if (candidate.arxiv) {
    const done = finish(
      await attempt({
        source: "arxiv",
        url: `https://arxiv.org/pdf/${candidate.arxiv}`,
        expect: "pdf",
      }),
    );
    if (done) return done;
  }
  if (doi) {
    if (input.contactEmail === undefined) {
      attempts.push({
        source: "unpaywall",
        url: "https://api.unpaywall.org/",
        outcome: "skipped",
        detail: "no contact email configured (GENTLE_SCIENCE_MAILTO)",
      });
    } else {
      const url = `https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(input.contactEmail)}`;
      const { response, stop } = await lookup("unpaywall", url);
      if (stop) return stop;
      if (response) {
        const record = parseJson(response.body);
        const locations = [
          record.best_oa_location,
          ...(Array.isArray(record.oa_locations) ? record.oa_locations : []),
        ];
        const urls = locations
          .map((l) =>
            typeof l === "object" && l !== null
              ? (l as Record<string, unknown>).url_for_pdf
              : undefined,
          )
          .filter((u): u is string => typeof u === "string");
        if (urls.length === 0) attempts.push({ source: "unpaywall", url, outcome: "no_location" });
        for (const pdf of urls) {
          const done = finish(await attempt({ source: "unpaywall", url: pdf, expect: "pdf" }));
          if (done) return done;
        }
      }
    }

    const search = `${EUROPEPMC}/search?query=${encodeURIComponent(`DOI:${doi}`)}&format=json&resultType=lite`;
    const { response, stop } = await lookup("europepmc", search);
    if (stop) return stop;
    if (response) {
      const results = (
        parseJson(response.body).resultList as { result?: Record<string, unknown>[] } | undefined
      )?.result;
      const hit = results?.find((r) => typeof r.pmcid === "string" && r.isOpenAccess === "Y");
      if (hit === undefined)
        attempts.push({ source: "europepmc", url: search, outcome: "no_location" });
      else {
        const done = finish(
          await attempt({
            source: "europepmc",
            url: `${EUROPEPMC}/${hit.pmcid as string}/fullTextXML`,
            expect: "jats",
          }),
        );
        if (done) return done;
      }
    }

    const landing = `https://doi.org/${doi}`;
    const page = await lookup("landing-page", landing);
    if (page.stop) return page.stop;
    if (page.response) {
      const meta =
        /<meta[^>]+name=["'](?:citation_pdf_url|fulltext_pdf_url)["'][^>]+content=["']([^"']+)["']/i.exec(
          page.response.body,
        );
      if (meta?.[1] === undefined)
        attempts.push({
          source: "landing-page",
          url: landing,
          outcome: "no_location",
          detail: "the page advertises no PDF address",
        });
      else {
        const done = finish(
          await attempt({
            source: "landing-page",
            url: new URL(meta[1], landing).toString(),
            expect: "pdf",
          }),
        );
        if (done) return done;
      }
    }
  }
  return { status: "not_found", attempts };
}

function parseJson(body: string): Record<string, unknown> {
  try {
    const value = JSON.parse(body);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
