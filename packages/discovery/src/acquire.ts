/**
 * Full-text acquisition — ADR-0010 decisions 4 to 7.
 *
 * For one work, try lawful locations in order and store what comes back by content hash. Every
 * attempt is reported. A response is accepted by what its bytes are, never by what the server
 * says they are: a PDF must start with `%PDF-`, and a landing page or login wall is never stored
 * as the article. Locations are asked in order: addresses the metadata already gives, arXiv,
 * Unpaywall (when a contact email is configured), Europe PMC (which serves JATS), Crossref's links,
 * keyed publisher APIs, and the full text a DOI landing page advertises in its own metadata,
 * rendered by a browser when a renderer is given (ADR-0028). The client says what it is; it does
 * not pose as something else or get past access controls: a check or wall is recorded as blocked.
 */

import {
  ASSET_MEDIA_TYPE,
  type AssetMediaType,
  detectMediaType,
  inspectElsevierXml,
  MAX_ASSET_BYTES,
  storeAsset,
} from "@gentle-science/library";
import { BudgetExceededError, type HttpClient, type HttpResponse } from "./http.js";
import { readLandingPage } from "./landing.js";

/**
 * Renders a page the way a browser would, for pages that need scripts to show their metadata
 * (ADR-0028 decision 3). The workbench supplies an offscreen browser; without one, plain HTTP is
 * all there is. A renderer never solves or waits out an anti-bot check: the reader sees the check
 * in the HTML it returns and stops.
 */
/**
 * A request to a site whose robot check the person chose not to pass (ADR-0028 decision 4): the
 * work records it as blocked, for the person to open later, never as a plain error.
 */
export class SiteBlockedError extends Error {
  override readonly name = "SiteBlockedError";
}
const outcomeOfError = (error: unknown): AttemptOutcome =>
  error instanceof Error && error.name === "SiteBlockedError" ? "blocked" : "error";

export interface PageRenderer {
  render(
    url: string,
    signal?: AbortSignal,
  ): Promise<{ readonly url: string; readonly html: string }>;
}

export interface FullTextCandidate {
  readonly doi?: string;
  readonly arxiv?: string;
  /** Open-access addresses the metadata already gave (OpenAlex, Semantic Scholar, arXiv entry). */
  readonly pdfUrls?: readonly string[];
}

export type AttemptSource =
  | "metadata"
  | "arxiv"
  | "unpaywall"
  | "europepmc"
  | "elsevier"
  | "springernature"
  | "crossref"
  | "landing-page"
  | "rendered-page"
  | "core";
export type AttemptOutcome =
  | "stored"
  | "not_pdf"
  | "not_jats"
  | "http_error"
  | "too_large"
  | "skipped"
  | "no_location"
  | "not_open"
  | "blocked"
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
  /**
   * Other forms of the same article stored beside `asset`: for an open-access Elsevier article,
   * the PDF (pages for locators) next to the XML (structure).
   */
  readonly companions?: readonly AcquiredAsset[];
  readonly attempts: readonly FullTextAttempt[];
}

interface Step {
  readonly source: AttemptSource;
  readonly url: string;
  readonly expect: "pdf" | "jats";
}

const isHttp = (url: string) => /^https?:\/\//i.test(url);
const EUROPEPMC = "https://www.ebi.ac.uk/europepmc/webservices/rest";

async function text(
  http: HttpClient,
  url: string,
  headers?: Readonly<Record<string, string>>,
): Promise<HttpResponse> {
  return http.get(url, headers ? { headers } : undefined);
}

/** Acquire the best open full text for a work, or say why none was found. */
export async function acquireFullText(input: {
  readonly candidate: FullTextCandidate;
  readonly libraryRoot: string;
  readonly http: HttpClient;
  readonly contactEmail?: string;
  /** Keys by credential name (`SCOPUS_API_KEY` is the Elsevier key, `SPRINGER_OA_API_KEY`). Never recorded. */
  readonly credentials?: Readonly<Record<string, string>>;
  readonly now?: () => Date;
  readonly signal?: AbortSignal;
  /** Renders pages that need a browser; absent outside the workbench. */
  readonly renderer?: PageRenderer;
  /**
   * A page shows a robot check: ask the person to pass it (ADR-0028 decision 4). Resolves true
   * when they did, and the page is read again through the session they passed it in (the `http`
   * client routes that site there); false when they skipped it. Absent outside the workbench.
   */
  readonly onBlocked?: (url: string) => Promise<boolean>;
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
        outcome: outcomeOfError(error),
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
  const keep = (
    source: AttemptSource,
    url: string,
    bytes: Buffer,
    mediaType: AssetMediaType,
    companions?: readonly AcquiredAsset[],
  ): FullTextResult => {
    const stored = storeAsset(input.libraryRoot, bytes);
    attempts.push({ source, url, outcome: "stored" });
    return {
      status: "stored",
      attempts,
      ...(companions && companions.length > 0 ? { companions } : {}),
      asset: {
        byteHash: stored.byteHash,
        mediaType,
        bytes: stored.bytes,
        retrievedFrom: url,
        retrievedAt: (input.now ?? (() => new Date()))().toISOString(),
        created: stored.created,
      },
    };
  };

  // `shown` is what is recorded when the request URL carries a key.
  const lookup = async (
    source: AttemptSource,
    requestUrl: string,
    options: {
      readonly headers?: Readonly<Record<string, string>>;
      readonly shown?: string;
      readonly binary?: boolean;
    } = {},
  ): Promise<{ response?: HttpResponse; stop?: FullTextResult }> => {
    const url = options.shown ?? requestUrl;
    try {
      const response = options.binary
        ? await getBytes(requestUrl, options.headers ? { headers: options.headers } : undefined)
        : await text(http, requestUrl, options.headers);
      if (response.status < 200 || response.status >= 300) {
        attempts.push({ source, url, outcome: "http_error", detail: `HTTP ${response.status}` });
        return {};
      }
      return { response };
    } catch (error) {
      if (error instanceof BudgetExceededError)
        return { stop: { status: "budget_exhausted", attempts } };
      attempts.push({
        source,
        url,
        outcome: outcomeOfError(error),
        detail: (error as Error).message,
      });
      return {};
    }
  };

  /**
   * The DOI's own page (ADR-0028 decision 2): follow redirect pages, read the published
   * metadata, try what it advertises. A page that needs a browser is rendered once when a
   * renderer is available. An anti-bot check or login wall is recorded as blocked and ends here.
   */
  const fromLandingPage = async (start: string): Promise<FullTextResult | undefined> => {
    let url = start;
    let rendered = false;
    const asked = new Set<string>();
    for (let hop = 0; hop < 5; hop++) {
      const source: AttemptSource = rendered ? "rendered-page" : "landing-page";
      let html: string;
      let at = url;
      if (rendered) {
        try {
          const page = await (input.renderer as PageRenderer).render(url, input.signal);
          html = page.html;
          at = page.url;
        } catch (error) {
          attempts.push({ source, url, outcome: "error", detail: (error as Error).message });
          return undefined;
        }
      } else {
        try {
          const response = await text(http, url);
          html = response.body;
          at = response.url ?? url;
          // A refusal page still says why it refused: a 403 anti-bot check is "blocked", not an error.
          if (
            (response.status < 200 || response.status >= 300) &&
            readLandingPage(html, url).blocked === undefined
          ) {
            attempts.push({
              source,
              url,
              outcome: "http_error",
              detail: `HTTP ${response.status}`,
            });
            if (input.renderer === undefined) return undefined;
            rendered = true;
            continue;
          }
        } catch (error) {
          if (error instanceof BudgetExceededError) return { status: "budget_exhausted", attempts };
          attempts.push({
            source,
            url,
            outcome: outcomeOfError(error),
            detail: (error as Error).message,
          });
          return undefined;
        }
      }
      const page = readLandingPage(html, at);
      if (page.blocked !== undefined) {
        attempts.push({
          source,
          url: at,
          outcome: "blocked",
          detail: `the page shows ${page.blocked}; open it in your browser`,
        });
        // The person may pass the check in a window the workbench opens; then the page is read again,
        // through the session they passed it in. Each page is asked about once.
        if (input.onBlocked !== undefined && !asked.has(at)) {
          asked.add(at);
          if (await input.onBlocked(at)) {
            url = at;
            rendered = false;
            continue;
          }
        }
        // A plain client may be refused where a browser is served; a browser that sees the check stops.
        if (rendered || input.renderer === undefined) return undefined;
        rendered = true;
        continue;
      }
      if (page.redirect !== undefined) {
        url = page.redirect;
        continue;
      }
      if (page.pdf.length === 0 && page.xml.length === 0) {
        attempts.push({
          source,
          url: at,
          outcome: "no_location",
          detail: "the page advertises no full-text address",
        });
        if (rendered || input.renderer === undefined) return undefined;
        rendered = true;
        continue;
      }
      for (const pdf of page.pdf) {
        const done = await attempt({ source, url: pdf, expect: "pdf" });
        if (done) return done;
      }
      for (const xml of page.xml) {
        const done = await attempt({ source, url: xml, expect: "jats" });
        if (done) return done;
      }
      return undefined;
    }
    attempts.push({
      source: "landing-page",
      url,
      outcome: "no_location",
      detail: "too many redirects",
    });
    return undefined;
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

    // Crossref's record lists the publisher's own full-text links (ADR-0028 decision 1). Keyed
    // publisher APIs are left to their own steps; a link that needs a token fails with its reason.
    const crossrefUrl = `https://api.crossref.org/works/${encodeURIComponent(doi)}${input.contactEmail ? `?mailto=${encodeURIComponent(input.contactEmail)}` : ""}`;
    const crossref = await lookup("crossref", crossrefUrl);
    if (crossref.stop) return crossref.stop;
    if (crossref.response) {
      const message = parseJson(crossref.response.body).message;
      const links = (
        typeof message === "object" && message !== null
          ? ((message as Record<string, unknown>).link as unknown[] | undefined)
          : undefined
      )
        ?.filter((l): l is Record<string, unknown> => typeof l === "object" && l !== null)
        .map((l) => ({
          url: String(l.URL ?? ""),
          type: String(l["content-type"] ?? "").toLowerCase(),
        }))
        .filter((l) => isHttp(l.url) && !/api\.elsevier\.com/i.test(l.url));
      const pdfLinks = (links ?? []).filter((l) => l.type === "application/pdf");
      const xmlLinks = (links ?? []).filter(
        (l) => l.type === "application/xml" || l.type === "text/xml",
      );
      if (pdfLinks.length === 0 && xmlLinks.length === 0)
        attempts.push({ source: "crossref", url: crossrefUrl, outcome: "no_location" });
      for (const link of pdfLinks) {
        const done = finish(await attempt({ source: "crossref", url: link.url, expect: "pdf" }));
        if (done) return done;
      }
      for (const link of xmlLinks) {
        const done = finish(await attempt({ source: "crossref", url: link.url, expect: "jats" }));
        if (done) return done;
      }
    }

    const elsevierKey = input.credentials?.SCOPUS_API_KEY;
    const elsevierUrl = `https://api.elsevier.com/content/article/doi/${encodeURIComponent(doi)}?view=FULL`;
    if (elsevierKey === undefined) {
      attempts.push({
        source: "elsevier",
        url: "https://api.elsevier.com/",
        outcome: "skipped",
        detail: "no Elsevier key (SCOPUS_API_KEY)",
      });
    } else {
      const { response, stop } = await lookup("elsevier", elsevierUrl, {
        headers: { "X-ELS-APIKey": elsevierKey, Accept: "text/xml" },
        binary: true,
      });
      if (stop) return stop;
      if (response) {
        const bytes = Buffer.from(response.bytes ?? Buffer.from(response.body, "utf8"));
        const article = inspectElsevierXml(bytes);
        // Retain exact XML only when coredata explicitly declares open access.
        if (article === undefined || !article.openAccess || !article.hasFullText)
          attempts.push({
            source: "elsevier",
            url: elsevierUrl,
            outcome: "no_location",
            detail:
              article === undefined
                ? "invalid Elsevier full-text XML"
                : "not open access, or no text returned",
          });
        else {
          // The PDF gives page locators; accept it only when Elsevier says it is the full
          // article (a subscription article answers 200 with a one-page preview and a WARNING).
          const pdfUrl = `${elsevierUrl.replace("?view=FULL", "")}?httpAccept=application/pdf`;
          const pdfAnswer = await lookup("elsevier", pdfUrl, {
            headers: { "X-ELS-APIKey": elsevierKey, Accept: "application/pdf" },
            binary: true,
          });
          if (pdfAnswer.stop) return pdfAnswer.stop;
          const companions: AcquiredAsset[] = [];
          if (pdfAnswer.response) {
            const status = headerOf(pdfAnswer.response, "x-els-status");
            const pdfBytes = Buffer.from(pdfAnswer.response.bytes ?? new Uint8Array());
            if (status !== "OK")
              attempts.push({
                source: "elsevier",
                url: pdfUrl,
                outcome: "not_open",
                detail: `x-els-status is ${status === undefined ? "absent" : `"${status}"`}, not OK`,
              });
            else if (detectMediaType(pdfBytes) !== ASSET_MEDIA_TYPE.pdf)
              attempts.push({
                source: "elsevier",
                url: pdfUrl,
                outcome: "not_pdf",
                detail: `the bytes are ${detectMediaType(pdfBytes)}`,
              });
            else if (pdfBytes.byteLength > MAX_ASSET_BYTES)
              attempts.push({
                source: "elsevier",
                url: pdfUrl,
                outcome: "too_large",
                detail: `${pdfBytes.byteLength} bytes`,
              });
            else {
              const stored = storeAsset(input.libraryRoot, pdfBytes);
              attempts.push({ source: "elsevier", url: pdfUrl, outcome: "stored" });
              companions.push({
                byteHash: stored.byteHash,
                mediaType: ASSET_MEDIA_TYPE.pdf,
                bytes: stored.bytes,
                retrievedFrom: pdfUrl,
                retrievedAt: (input.now ?? (() => new Date()))().toISOString(),
                created: stored.created,
              });
            }
          }
          return keep("elsevier", elsevierUrl, bytes, ASSET_MEDIA_TYPE.elsevierXml, companions);
        }
      }
    }

    const springerKey = input.credentials?.SPRINGER_OA_API_KEY;
    const springerShown = `https://api.springernature.com/openaccess/json?q=doi:${encodeURIComponent(doi)}`;
    if (springerKey === undefined) {
      attempts.push({
        source: "springernature",
        url: "https://api.springernature.com/",
        outcome: "skipped",
        detail: "no SpringerNature open-access key (SPRINGER_OA_API_KEY)",
      });
    } else {
      const { response, stop } = await lookup(
        "springernature",
        `${springerShown}&api_key=${encodeURIComponent(springerKey)}`,
        { shown: springerShown },
      );
      if (stop) return stop;
      if (response) {
        const records = parseJson(response.body).records;
        const html = Array.isArray(records)
          ? (records[0] as Record<string, unknown> | undefined)?.fullTextHtml
          : undefined;
        if (typeof html !== "string" || html.trim() === "")
          attempts.push({
            source: "springernature",
            url: springerShown,
            outcome: "no_location",
            detail: "no open-access full text",
          });
        else
          return keep(
            "springernature",
            springerShown,
            Buffer.from(html, "utf8"),
            ASSET_MEDIA_TYPE.html,
          );
      }
    }

    const landing = `https://doi.org/${doi}`;
    const done = await fromLandingPage(landing);
    if (done) return done;

    // CORE aggregates repository copies; it needs a free key and comes last (#155).
    const coreKey = input.credentials?.CORE_API_KEY;
    const coreSearch = `https://api.core.ac.uk/v3/search/works?q=${encodeURIComponent(`doi:"${doi}"`)}&limit=5`;
    if (coreKey === undefined) {
      attempts.push({
        source: "core",
        url: "https://api.core.ac.uk/",
        outcome: "skipped",
        detail: "no CORE key (CORE_API_KEY)",
      });
    } else {
      const { response, stop } = await lookup("core", coreSearch, {
        headers: { Authorization: `Bearer ${coreKey}`, Accept: "application/json" },
      });
      if (stop) return stop;
      if (response) {
        const results = parseJson(response.body).results;
        const urls = (Array.isArray(results) ? results : [])
          .map((r) =>
            typeof r === "object" && r !== null
              ? (r as Record<string, unknown>).downloadUrl
              : undefined,
          )
          .filter((u): u is string => typeof u === "string" && u !== "");
        if (urls.length === 0)
          attempts.push({ source: "core", url: coreSearch, outcome: "no_location" });
        for (const url of urls) {
          const done = finish(await attempt({ source: "core", url, expect: "pdf" }));
          if (done) return done;
        }
      }
    }
  }
  return { status: "not_found", attempts };
}

function headerOf(response: HttpResponse, name: string): string | undefined {
  const key = Object.keys(response.headers).find((k) => k.toLowerCase() === name);
  return key === undefined ? undefined : response.headers[key];
}

function parseJson(body: string): Record<string, unknown> {
  try {
    const value = JSON.parse(body);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
