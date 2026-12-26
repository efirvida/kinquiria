/**
 * Full-text acquisition — ADR-0010 decisions 4 to 7.
 *
 * For one work, try lawful locations in order and store what comes back by content hash. Every
 * attempt is reported. A response is accepted by what its bytes are, never by what the server
 * says they are: a PDF must start with `%PDF-`, and a landing page or login wall is never stored
 * as the article. The order of sources is declared once, in `acquire-sources.ts`: each source
 * returns candidate locations and this file's one pipeline fetches, validates and stores them. A
 * location that is blocked or fails never ends the search: it is recorded and the next is tried.
 * The client says what it is; it does not pose as something else or get past access controls: a
 * check or wall is recorded as blocked.
 */

import { appendFileSync } from "node:fs";
import {
  ASSET_MEDIA_TYPE,
  type AssetMediaType,
  detectMediaType,
  MAX_ASSET_BYTES,
  storeAsset,
} from "@kinquiria/library";
import { SOURCES } from "./acquire-sources.js";
import { BudgetExceededError, type HttpClient, type HttpResponse } from "./http.js";
import { readLandingPage } from "./landing.js";
import {
  entryUrl,
  fullTextAddresses,
  type LoadedProfile,
  matchProfile,
  type ProfileTag,
  profileHttp,
  profileTag,
  type SitePacer,
  sharedPacer,
} from "./publisher-profile.js";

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
  | "openalex"
  | "europepmc"
  | "pmc"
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
  /** The publisher profile that produced this attempt (ADR-0070); absent for every other attempt. */
  readonly profile?: ProfileTag;
}

/** Which form of the article an open copy is, when its source says. */
export type FullTextVersion = "published" | "accepted" | "submitted";

export interface AcquiredAsset {
  readonly byteHash: string;
  readonly mediaType: AssetMediaType;
  readonly bytes: number;
  readonly retrievedFrom: string;
  readonly retrievedAt: string;
  /** The version the source declared for this copy; absent when it declared none. */
  readonly version?: FullTextVersion;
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

/** What a source proposes: an address, and how to read what is behind it. */
export interface Location {
  readonly url: string;
  /** `landing` is an HTML page that advertises the full text (read by the landing-page parser). */
  readonly expect: "pdf" | "jats" | "landing";
  readonly version?: FullTextVersion;
}

/**
 * What a source works with: record an attempt, ask a JSON/HTML question, keep bytes it fetched
 * itself. A spent request budget throws `BudgetExceededError`, which ends the whole acquisition.
 */
export interface Run {
  readonly doi: string;
  readonly candidate: FullTextCandidate;
  readonly contactEmail: string | undefined;
  readonly credentials: Readonly<Record<string, string>>;
  record(attempt: FullTextAttempt): void;
  /** One request; a failure or non-2xx answer is recorded and gives `undefined`. */
  lookup(
    source: AttemptSource,
    requestUrl: string,
    options?: {
      readonly headers?: Readonly<Record<string, string>>;
      readonly shown?: string;
      readonly binary?: boolean;
    },
  ): Promise<HttpResponse | undefined>;
  /** Store bytes a source fetched itself as a result (the publisher's own API answers). */
  keep(
    source: AttemptSource,
    url: string,
    bytes: Buffer,
    mediaType: AssetMediaType,
    companions?: readonly AcquiredAsset[],
  ): FullTextResult;
  /** Store bytes and describe them, without ending the search (a companion asset). */
  asset(url: string, bytes: Buffer, mediaType: AssetMediaType): AcquiredAsset;
}

/** `Accept` for requests that expect a PDF or article XML; a landing page or JSON API asks for nothing. */
export const FULLTEXT_ACCEPT = "application/pdf,application/xml;q=0.9,*/*;q=0.8";

const isHttp = (url: string) => /^https?:\/\//i.test(url);

/** Same address up to its fragment and a trailing slash, so one location is not asked twice. */
const normalized = (url: string) => url.replace(/#.*$/, "").replace(/\/$/, "");

/**
 * Sources whose locations are open copies, often in a repository behind a robot check: a check
 * there is the person's to pass (ADR-0028 decision 4), as on the DOI's own page. A publisher's
 * link (Crossref, Elsevier, Springer Nature) is not asked about on its own.
 */
const OPEN_COPY_SOURCES: ReadonlySet<AttemptSource> = new Set([
  "metadata",
  "arxiv",
  "unpaywall",
  "openalex",
  "europepmc",
  "pmc",
  "core",
]);

/** With KINQUIRIA_TRACE_FULLTEXTS set: the start of an HTML body served where a file was expected. No headers, no cookies. */
function traceBody(url: string, body: string): void {
  const file = process.env.KINQUIRIA_TRACE_FULLTEXTS ?? process.env.GS_TRACE_FULLTEXTS;
  if (!file) return;
  appendFileSync(
    file,
    `${JSON.stringify({ at: new Date().toISOString(), side: "acquire", what: "html instead of file", url, body: body.slice(0, 2048) })}\n`,
  );
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
};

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
  /** Publisher profiles in precedence order (ADR-0070): where a matched work's publisher puts its open copy. */
  readonly profiles?: readonly LoadedProfile[];
  /** Spaces the requests one profile's site gets, across works; one shared by default. */
  readonly pacer?: SitePacer;
}): Promise<FullTextResult> {
  const { candidate } = input;
  const attempts: FullTextAttempt[] = [];
  if (input.http.getBytes === undefined)
    throw new Error("the HTTP client cannot fetch binary content");
  // The client is the caller's, wrapped for the matched profile's site (its spacing and time limit).
  let http: HttpClient = input.http;
  const getBytes: NonNullable<HttpClient["getBytes"]> = (url, init) =>
    (http.getBytes as NonNullable<HttpClient["getBytes"]>)(url, init);
  const profiles = input.profiles ?? [];
  let active: LoadedProfile | undefined;
  const adopt = (profile: LoadedProfile) => {
    active = profile;
    http = profileHttp(input.http, profile, input.pacer ?? sharedPacer);
  };
  // Set while the profile's own steps run: what they attempt records the profile.
  let tagged: ProfileTag | undefined;
  const tried = new Set<string>();
  // Addresses the plain client was refused on (a block, or a check page in place of the file). When the
  // person passes a check they are triable once more, through the session; then the set is emptied.
  const refused = new Set<string>();
  // Addresses the person was already asked about, whatever the step: each is asked once per work.
  const asked = new Set<string>();
  /** Offer the person the window for an address that shows a check; true when they passed it. */
  const offer = async (url: string): Promise<boolean> => {
    if (input.onBlocked === undefined || asked.has(normalized(url))) return false;
    asked.add(normalized(url));
    if (!(await input.onBlocked(url))) return false;
    retryRefused();
    return true;
  };
  const doi = candidate.doi?.trim();
  const now = () => (input.now ?? (() => new Date()))().toISOString();
  const note = (
    source: AttemptSource,
    url: string,
    outcome: AttemptOutcome,
    detail?: string,
  ): undefined => {
    attempts.push({
      source,
      url,
      outcome,
      ...(detail === undefined ? {} : { detail }),
      ...(tagged === undefined ? {} : { profile: tagged }),
    });
    if (outcome === "blocked" || outcome === "not_pdf" || outcome === "not_jats")
      refused.add(normalized(url));
    return undefined;
  };
  const failure = (source: AttemptSource, url: string, error: unknown): undefined => {
    if (error instanceof BudgetExceededError) throw error;
    return note(source, url, outcomeOfError(error), (error as Error).message);
  };
  const describe = (url: string, bytes: Buffer | Uint8Array, mediaType: AssetMediaType) => {
    const stored = storeAsset(input.libraryRoot, bytes);
    return {
      byteHash: stored.byteHash,
      mediaType,
      bytes: stored.bytes,
      retrievedFrom: url,
      retrievedAt: now(),
      created: stored.created,
    };
  };

  /** One address, one pipeline: fetch, cap the size, accept by magic bytes. */
  const fetchFullText = async (
    source: AttemptSource,
    location: Location,
    hopped = false,
  ): Promise<FullTextResult | undefined> => {
    const { url } = location;
    if (tried.has(normalized(url))) return undefined;
    tried.add(normalized(url));
    if (!isHttp(url)) return note(source, url, "skipped", "not an http(s) address");
    input.signal?.throwIfAborted();
    let response: HttpResponse;
    try {
      response = await getBytes(url, {
        headers: { accept: FULLTEXT_ACCEPT },
        ...(input.signal ? { signal: input.signal } : {}),
      });
    } catch (error) {
      return failure(source, url, error);
    }
    if (response.status < 200 || response.status >= 300) {
      // A refusal is recorded as what it is: the server will not serve this client.
      if (response.status !== 401 && response.status !== 403)
        return note(source, url, "http_error", `HTTP ${response.status}`);
      const challenge = Object.entries(response.headers).some(
        ([name, value]) => name.toLowerCase() === "cf-mitigated" && value === "challenge",
      );
      const check =
        challenge ||
        (response.status === 403 &&
          readLandingPage(response.body || Buffer.from(response.bytes ?? []).toString("utf8"), url)
            .blocked !== undefined);
      note(
        source,
        url,
        "blocked",
        `HTTP ${response.status}: the server refuses this client${check ? " with an anti-bot check (Cloudflare)" : ""}; open it in your browser`,
      );
      return check && OPEN_COPY_SOURCES.has(source) && (await offer(url))
        ? fetchFullText(source, location, hopped)
        : undefined;
    }
    const bytes = response.bytes ?? new Uint8Array();
    if (bytes.byteLength > MAX_ASSET_BYTES)
      return note(source, url, "too_large", `${bytes.byteLength} bytes`);
    const detected = detectMediaType(bytes);
    const wanted = location.expect === "pdf" ? ASSET_MEDIA_TYPE.pdf : ASSET_MEDIA_TYPE.jats;
    if (detected !== wanted) {
      // A check page served in place of the file is a block, not a bad file.
      const check =
        detected === ASSET_MEDIA_TYPE.html
          ? readLandingPage(Buffer.from(bytes).toString("utf8"), url).blocked
          : undefined;
      if (check !== undefined) {
        note(source, url, "blocked", `the server answers with ${check}; open it in your browser`);
        return OPEN_COPY_SOURCES.has(source) && (await offer(url))
          ? fetchFullText(source, location, hopped)
          : undefined;
      }
      note(
        source,
        url,
        location.expect === "pdf" ? "not_pdf" : "not_jats",
        `the bytes are ${detected}`,
      );
      // An HTML page where the file was expected (a reader, a redirect) is read once as a page.
      if (detected !== ASSET_MEDIA_TYPE.html || hopped) return undefined;
      const html = Buffer.from(bytes).toString("utf8");
      traceBody(url, html);
      const read = readLandingPage(html, url);
      const next: Location[] = [
        ...(read.redirect === undefined ? [] : [{ ...location, url: read.redirect }]),
        ...read.pdf.map((address) => ({ ...location, url: address, expect: "pdf" as const })),
        ...read.xml.map((address) => ({ ...location, url: address, expect: "jats" as const })),
      ];
      for (const follow of next) {
        const done = await fetchFullText(source, follow, true);
        if (done) return done;
      }
      return undefined;
    }
    attempts.push({
      source,
      url,
      outcome: "stored",
      ...(location.version === undefined ? {} : { detail: `${location.version} version` }),
      ...(tagged === undefined ? {} : { profile: tagged }),
    });
    return {
      status: "stored",
      attempts,
      asset: {
        ...describe(url, bytes, detected),
        ...(location.version === undefined ? {} : { version: location.version }),
      },
    };
  };

  /** The addresses refused so far are triable once more, through the session the person just passed. */
  const retryRefused = () => {
    for (const address of refused) tried.delete(address);
    refused.clear();
  };

  /**
   * The profile's own full-text addresses for this work, in its order (ADR-0070). `landingUrl` is where the
   * article's page ended up, when known: the ids the profile captures come from it.
   */
  const fromProfile = async (
    profile: LoadedProfile,
    landingUrl?: string,
  ): Promise<FullTextResult | undefined> => {
    const addresses = fullTextAddresses(profile, {
      ...(doi === undefined ? {} : { doi }),
      ...(landingUrl === undefined ? {} : { landingUrl }),
    });
    tagged = profileTag(profile);
    try {
      for (const address of addresses) {
        const done = await fetchFullText("landing-page", address);
        if (done) return done;
      }
    } finally {
      tagged = undefined;
    }
    return undefined;
  };

  /**
   * A site known to show a robot check goes to the person's window at once, before anything is requested of
   * it; then its addresses are fetched, through the session they passed.
   */
  const profileStep = async (profile: LoadedProfile): Promise<FullTextResult | undefined> => {
    const door = entryUrl(profile);
    if (profile.checks === true && input.onBlocked !== undefined && door !== undefined) {
      if (await input.onBlocked(door)) retryRefused();
    }
    return fromProfile(profile);
  };

  /**
   * An HTML page that advertises its full text (ADR-0028 decision 2): follow redirect pages, read
   * the published metadata, try what it advertises. For the DOI's own page (`interactive`) a page
   * that needs a browser is rendered once when a renderer is available and a robot check may be
   * passed by the person. Elsewhere (a repository's page) the page is read as it comes, and an
   * anti-bot check or login wall is recorded as blocked and ends that location, not the search.
   */
  const fromLandingPage = async (
    owner: AttemptSource,
    location: Location,
    interactive: boolean,
  ): Promise<FullTextResult | undefined> => {
    let url = location.url;
    let rendered = false;
    const canRender = interactive && input.renderer !== undefined;
    for (let hop = 0; hop < 5; hop++) {
      const source: AttemptSource = interactive
        ? rendered
          ? "rendered-page"
          : "landing-page"
        : owner;
      let html: string;
      let at = url;
      if (rendered) {
        try {
          const page = await (input.renderer as PageRenderer).render(url, input.signal);
          html = page.html;
          at = page.url;
        } catch (error) {
          return failure(source, url, error);
        }
      } else {
        try {
          const response = await http.get(url, input.signal ? { signal: input.signal } : undefined);
          html = response.body;
          at = response.url ?? url;
          // A refusal page still says why it refused: a 403 anti-bot check is "blocked", not an error.
          if (
            (response.status < 200 || response.status >= 300) &&
            readLandingPage(html, url).blocked === undefined
          ) {
            note(source, url, "http_error", `HTTP ${response.status}`);
            if (!canRender) return undefined;
            rendered = true;
            continue;
          }
        } catch (error) {
          return failure(source, url, error);
        }
      }
      const page = readLandingPage(html, at, { anchors: !interactive });
      if (page.blocked !== undefined) {
        note(source, at, "blocked", `the page shows ${page.blocked}; open it in your browser`);
        // The person may pass the check in a window the workbench opens; then the page is read again,
        // through the session they passed it in. Each page is asked about once. An open copy's
        // page in a repository gets the same offer as the DOI's own page.
        if ((interactive || OPEN_COPY_SOURCES.has(owner)) && (await offer(at))) {
          url = at;
          rendered = false;
          continue;
        }
        // A plain client may be refused where a browser is served; a browser that sees the check stops.
        if (rendered || !canRender) return undefined;
        rendered = true;
        continue;
      }
      if (page.redirect !== undefined) {
        url = page.redirect;
        continue;
      }
      // The publisher's own addresses come before what its page advertises; the page's host may be the match.
      if (interactive) {
        const known = active ?? matchProfile(profiles, { host: hostOf(at) });
        if (known !== undefined) {
          if (active === undefined) adopt(known);
          const done = await fromProfile(known, at);
          if (done) return done;
        }
      }
      if (page.pdf.length === 0 && page.xml.length === 0) {
        note(source, at, "no_location", "the page advertises no full-text address");
        if (rendered || !canRender) return undefined;
        rendered = true;
        continue;
      }
      const version = location.version === undefined ? {} : { version: location.version };
      if ([...page.pdf, ...page.xml].every((address) => tried.has(normalized(address))))
        return note(source, at, "no_location", "the page's full-text addresses were already tried");
      for (const pdf of page.pdf) {
        const done = await fetchFullText(source, { url: pdf, expect: "pdf", ...version });
        if (done) return done;
      }
      for (const xml of page.xml) {
        const done = await fetchFullText(source, { url: xml, expect: "jats", ...version });
        if (done) return done;
      }
      return undefined;
    }
    return note(owner, url, "no_location", "too many redirects");
  };

  const run: Run = {
    doi: doi ?? "",
    candidate,
    contactEmail: input.contactEmail,
    credentials: input.credentials ?? {},
    record: (attempt) => void attempts.push(attempt),
    async lookup(source, requestUrl, options = {}) {
      const url = options.shown ?? requestUrl;
      try {
        const init = options.headers ? { headers: options.headers } : undefined;
        const response = options.binary
          ? await getBytes(requestUrl, init)
          : await http.get(requestUrl, init);
        if (response.status < 200 || response.status >= 300)
          return note(source, url, "http_error", `HTTP ${response.status}`);
        return response;
      } catch (error) {
        return failure(source, url, error);
      }
    },
    keep(source, url, bytes, mediaType, companions) {
      const asset = describe(url, bytes, mediaType);
      attempts.push({ source, url, outcome: "stored" });
      return {
        status: "stored",
        attempts,
        ...(companions && companions.length > 0 ? { companions } : {}),
        asset,
      };
    },
    asset: describe,
  };

  const matched = doi === undefined ? undefined : matchProfile(profiles, { doi });
  if (matched !== undefined) adopt(matched);
  try {
    for (const source of SOURCES) {
      if (source.needsDoi && doi === undefined) continue;
      // The matched profile's addresses come before the generic landing step; the chain stays the fallback.
      if (source.id === "landing-page" && matched !== undefined) {
        const done = await profileStep(matched);
        if (done) return done;
      }
      const located = await source.locate(run);
      if ("done" in located) return located.done;
      for (const location of located.locations) {
        const done =
          location.expect === "landing"
            ? await fromLandingPage(source.id, location, source.interactive === true)
            : await fetchFullText(source.id, location);
        if (done) return done;
      }
    }
  } catch (error) {
    if (error instanceof BudgetExceededError) return { status: "budget_exhausted", attempts };
    throw error;
  }
  return { status: "not_found", attempts };
}
