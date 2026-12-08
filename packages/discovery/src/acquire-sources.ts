/**
 * The places a full text is looked for, in the order they are asked — ADR-0010, ADR-0028.
 *
 * A source is one small function: it asks its provider about the work and returns candidate
 * locations (or, for the keyed publisher APIs that answer with the article itself, the stored
 * result). It never fetches a file and never validates one; the pipeline in `acquire.ts` does
 * that, the same way for every source. Every route here is open access or needs a key the person
 * holds. The order: addresses the metadata gives, arXiv, Unpaywall, Europe PMC and the PMC
 * open-access service, Crossref's links, the keyed publisher APIs, OpenAlex's published-version
 * open copies, the DOI's own landing page, OpenAlex's accepted manuscripts and preprints (which
 * still exist when the publisher's page is behind a check), and last CORE.
 */

import {
  ASSET_MEDIA_TYPE,
  detectMediaType,
  inspectElsevierXml,
  MAX_ASSET_BYTES,
} from "@kinquiria/library";
import type {
  AcquiredAsset,
  AttemptSource,
  FullTextResult,
  FullTextVersion,
  Location,
  Run,
} from "./acquire.js";
import { openalex } from "./providers.js";

export type Located =
  | { readonly locations: readonly Location[] }
  /** The source answered with the article itself and stored it. */
  | { readonly done: FullTextResult };

export interface Source {
  readonly id: AttemptSource;
  /** Needs the work's DOI; skipped without one. */
  readonly needsDoi?: true;
  /** Its landing pages may be rendered and a robot check passed by the person (the DOI's own page). */
  readonly interactive?: true;
  locate(run: Run): Promise<Located>;
}

const none: Located = { locations: [] };
const isHttp = (url: string) => /^https?:\/\//i.test(url);
const EUROPEPMC = "https://www.ebi.ac.uk/europepmc/webservices/rest";
const PMC_OA = "https://www.ncbi.nlm.nih.gov/pmc/utils/oa/oa.fcgi";
/** Open copies one work may bring, so a work with dozens of repository copies cannot spend a budget. */
const MOST_OPEN_COPIES = 8;

function parseJson(body: string): Record<string, unknown> {
  try {
    const value = JSON.parse(body);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const objects = (value: unknown): Record<string, unknown>[] =>
  (Array.isArray(value) ? value : []).filter(
    (item): item is Record<string, unknown> => typeof item === "object" && item !== null,
  );

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;

/** The version Unpaywall and OpenAlex both name `publishedVersion`, `acceptedVersion`, `submittedVersion`. */
export function versionOf(value: unknown): FullTextVersion | undefined {
  return value === "publishedVersion"
    ? "published"
    : value === "acceptedVersion"
      ? "accepted"
      : value === "submittedVersion"
        ? "submitted"
        : undefined;
}

function headerOf(headers: Readonly<Record<string, string>>, name: string): string | undefined {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  return key === undefined ? undefined : headers[key];
}

const metadata: Source = {
  id: "metadata",
  async locate(run) {
    return {
      locations: (run.candidate.pdfUrls ?? []).map((url) => ({ url, expect: "pdf" as const })),
    };
  },
};

const arxiv: Source = {
  id: "arxiv",
  async locate(run) {
    return run.candidate.arxiv === undefined
      ? none
      : {
          locations: [{ url: `https://arxiv.org/pdf/${run.candidate.arxiv}`, expect: "pdf" }],
        };
  },
};

const unpaywall: Source = {
  id: "unpaywall",
  needsDoi: true,
  async locate(run) {
    if (run.contactEmail === undefined) {
      run.record({
        source: "unpaywall",
        url: "https://api.unpaywall.org/",
        outcome: "skipped",
        detail: "no contact email configured (KINQUIRIA_MAILTO)",
      });
      return none;
    }
    const url = `https://api.unpaywall.org/v2/${encodeURIComponent(run.doi)}?email=${encodeURIComponent(run.contactEmail)}`;
    const response = await run.lookup("unpaywall", url);
    if (response === undefined) return none;
    const record = parseJson(response.body);
    const locations = objects([record.best_oa_location, ...objects(record.oa_locations)]).flatMap(
      (location) => {
        const pdf = text(location.url_for_pdf);
        const version = versionOf(location.version);
        return pdf === undefined
          ? []
          : [{ url: pdf, expect: "pdf" as const, ...(version ? { version } : {}) }];
      },
    );
    if (locations.length === 0) run.record({ source: "unpaywall", url, outcome: "no_location" });
    return { locations };
  },
};

/** Europe PMC's answer for the DOI, asked once however many sources need it. */
const europePmcHits = new WeakMap<Run, Promise<Record<string, unknown> | undefined>>();
function europePmcHit(run: Run): Promise<Record<string, unknown> | undefined> {
  let hit = europePmcHits.get(run);
  if (hit === undefined) {
    hit = (async () => {
      const search = `${EUROPEPMC}/search?query=${encodeURIComponent(`DOI:${run.doi}`)}&format=json&resultType=lite`;
      const response = await run.lookup("europepmc", search);
      if (response === undefined) return undefined;
      const results = (
        parseJson(response.body).resultList as { result?: Record<string, unknown>[] } | undefined
      )?.result;
      const found = results?.find((r) => typeof r.pmcid === "string" && r.isOpenAccess === "Y");
      if (found === undefined)
        run.record({ source: "europepmc", url: search, outcome: "no_location" });
      return found;
    })();
    europePmcHits.set(run, hit);
  }
  return hit;
}

const europepmc: Source = {
  id: "europepmc",
  needsDoi: true,
  async locate(run) {
    const hit = await europePmcHit(run);
    return hit === undefined
      ? none
      : { locations: [{ url: `${EUROPEPMC}/${hit.pmcid as string}/fullTextXML`, expect: "jats" }] };
  },
};

/**
 * PubMed Central's own open-access service: for an open-access PMCID it lists the package files
 * and, for many articles, the PDF. The links are `ftp://` addresses on a host that also serves
 * them over https. The `tgz` package is not unpacked here, so only a PDF link is a location.
 */
const pmc: Source = {
  id: "pmc",
  needsDoi: true,
  async locate(run) {
    const hit = await europePmcHit(run);
    if (hit === undefined) return none;
    const url = `${PMC_OA}?id=${encodeURIComponent(hit.pmcid as string)}`;
    const response = await run.lookup("pmc", url);
    if (response === undefined) return none;
    const links = [...response.body.matchAll(/<link\b([^>]*)>/gi)].map((match) => ({
      format: /\bformat="([^"]*)"/i.exec(match[1] ?? "")?.[1],
      href: /\bhref="([^"]*)"/i.exec(match[1] ?? "")?.[1],
    }));
    const pdf = links.find((link) => link.format === "pdf" && link.href !== undefined)?.href;
    if (pdf === undefined) {
      const error = /<error\b[^>]*code="([^"]*)"/i.exec(response.body)?.[1];
      run.record({
        source: "pmc",
        url,
        outcome: "no_location",
        detail:
          error ??
          (links.some((link) => link.format === "tgz")
            ? "the service offers only a tgz package, which is not unpacked"
            : "the service lists no PDF"),
      });
      return none;
    }
    return { locations: [{ url: pdf.replace(/^ftp:\/\//i, "https://"), expect: "pdf" }] };
  },
};

/** Crossref's record lists the publisher's own full-text links (ADR-0028 decision 1). */
const crossref: Source = {
  id: "crossref",
  needsDoi: true,
  async locate(run) {
    const url = `https://api.crossref.org/works/${encodeURIComponent(run.doi)}${run.contactEmail ? `?mailto=${encodeURIComponent(run.contactEmail)}` : ""}`;
    const response = await run.lookup("crossref", url);
    if (response === undefined) return none;
    const message = parseJson(response.body).message;
    const links = objects(
      typeof message === "object" && message !== null
        ? (message as Record<string, unknown>).link
        : undefined,
    )
      .map((l) => ({
        url: String(l.URL ?? ""),
        type: String(l["content-type"] ?? "").toLowerCase(),
      }))
      // Keyed publisher APIs are left to their own steps.
      .filter((l) => isHttp(l.url) && !/api\.elsevier\.com/i.test(l.url));
    const locations: Location[] = [
      ...links
        .filter((l) => l.type === "application/pdf")
        .map((l) => ({ url: l.url, expect: "pdf" as const })),
      ...links
        .filter((l) => l.type === "application/xml" || l.type === "text/xml")
        .map((l) => ({ url: l.url, expect: "jats" as const })),
    ];
    if (locations.length === 0) run.record({ source: "crossref", url, outcome: "no_location" });
    return { locations };
  },
};

const elsevier: Source = {
  id: "elsevier",
  needsDoi: true,
  async locate(run) {
    const key = run.credentials.SCOPUS_API_KEY;
    if (key === undefined) {
      run.record({
        source: "elsevier",
        url: "https://api.elsevier.com/",
        outcome: "skipped",
        detail: "no Elsevier key (SCOPUS_API_KEY)",
      });
      return none;
    }
    const url = `https://api.elsevier.com/content/article/doi/${encodeURIComponent(run.doi)}?view=FULL`;
    const response = await run.lookup("elsevier", url, {
      headers: { "X-ELS-APIKey": key, Accept: "text/xml" },
      binary: true,
    });
    if (response === undefined) return none;
    const bytes = Buffer.from(response.bytes ?? Buffer.from(response.body, "utf8"));
    const article = inspectElsevierXml(bytes);
    // Retain exact XML only when coredata explicitly declares open access.
    if (article === undefined || !article.openAccess || !article.hasFullText) {
      run.record({
        source: "elsevier",
        url,
        outcome: "no_location",
        detail:
          article === undefined
            ? "invalid Elsevier full-text XML"
            : "not open access, or no text returned",
      });
      return none;
    }
    // The PDF gives page locators; accept it only when Elsevier says it is the full article (a
    // subscription article answers 200 with a one-page preview and a WARNING).
    const pdfUrl = `${url.replace("?view=FULL", "")}?httpAccept=application/pdf`;
    const answer = await run.lookup("elsevier", pdfUrl, {
      headers: { "X-ELS-APIKey": key, Accept: "application/pdf" },
      binary: true,
    });
    const companions: AcquiredAsset[] = [];
    if (answer !== undefined) {
      const status = headerOf(answer.headers, "x-els-status");
      const pdfBytes = Buffer.from(answer.bytes ?? new Uint8Array());
      if (status !== "OK")
        run.record({
          source: "elsevier",
          url: pdfUrl,
          outcome: "not_open",
          detail: `x-els-status is ${status === undefined ? "absent" : `"${status}"`}, not OK`,
        });
      else if (detectMediaType(pdfBytes) !== ASSET_MEDIA_TYPE.pdf)
        run.record({
          source: "elsevier",
          url: pdfUrl,
          outcome: "not_pdf",
          detail: `the bytes are ${detectMediaType(pdfBytes)}`,
        });
      else if (pdfBytes.byteLength > MAX_ASSET_BYTES)
        run.record({
          source: "elsevier",
          url: pdfUrl,
          outcome: "too_large",
          detail: `${pdfBytes.byteLength} bytes`,
        });
      else {
        run.record({ source: "elsevier", url: pdfUrl, outcome: "stored" });
        companions.push(run.asset(pdfUrl, pdfBytes, ASSET_MEDIA_TYPE.pdf));
      }
    }
    return { done: run.keep("elsevier", url, bytes, ASSET_MEDIA_TYPE.elsevierXml, companions) };
  },
};

const springernature: Source = {
  id: "springernature",
  needsDoi: true,
  async locate(run) {
    const key = run.credentials.SPRINGER_OA_API_KEY;
    if (key === undefined) {
      run.record({
        source: "springernature",
        url: "https://api.springernature.com/",
        outcome: "skipped",
        detail: "no SpringerNature open-access key (SPRINGER_OA_API_KEY)",
      });
      return none;
    }
    const shown = `https://api.springernature.com/openaccess/json?q=doi:${encodeURIComponent(run.doi)}`;
    const response = await run.lookup(
      "springernature",
      `${shown}&api_key=${encodeURIComponent(key)}`,
      {
        shown,
      },
    );
    if (response === undefined) return none;
    const records = parseJson(response.body).records;
    const html = Array.isArray(records)
      ? (records[0] as Record<string, unknown> | undefined)?.fullTextHtml
      : undefined;
    if (typeof html !== "string" || html.trim() === "") {
      run.record({
        source: "springernature",
        url: shown,
        outcome: "no_location",
        detail: "no open-access full text",
      });
      return none;
    }
    return {
      done: run.keep("springernature", shown, Buffer.from(html, "utf8"), ASSET_MEDIA_TYPE.html),
    };
  },
};

/** OpenAlex's open copies of the DOI's work, ranked; asked once however many sources use them. */
const openAlexCopies = new WeakMap<Run, Promise<readonly Location[]>>();
function openAlexLocations(run: Run): Promise<readonly Location[]> {
  let copies = openAlexCopies.get(run);
  if (copies === undefined) {
    copies = (async () => {
      const base = `https://api.openalex.org/works/doi:${encodeURIComponent(run.doi).replace(/%2F/gi, "/")}`;
      const shown = `${base}?select=best_oa_location,locations${run.contactEmail ? `&mailto=${encodeURIComponent(run.contactEmail)}` : ""}`;
      const signed = openalex().authorize?.(shown, run.credentials)?.url ?? shown;
      const response = await run.lookup("openalex", signed, { shown });
      if (response === undefined) return [];
      const record = parseJson(response.body);
      const open = objects([record.best_oa_location, ...objects(record.locations)]).filter(
        (copy) => copy.is_oa === true,
      );
      const ownPage = `https://doi.org/${run.doi}`.toLowerCase();
      const ranked: { location: Location; tier: number; version: number }[] = [];
      for (const copy of open) {
        const version = versionOf(copy.version);
        const rank = version === undefined ? VERSIONS.length : VERSIONS.indexOf(version);
        const add = (url: string | undefined, expect: "pdf" | "landing", tier: number) => {
          if (url !== undefined && isHttp(url) && url.toLowerCase() !== ownPage)
            ranked.push({
              location: { url, expect, ...(version ? { version } : {}) },
              tier,
              version: rank,
            });
        };
        const type = (copy.source as Record<string, unknown> | undefined)?.type;
        add(text(copy.pdf_url), "pdf", 0);
        // The DOI's own page is the landing-page step's, which can render it and ask the person.
        add(text(copy.landing_page_url), "landing", type === "repository" ? 1 : 2);
      }
      // Stable: equal copies keep OpenAlex's own order.
      ranked.sort((a, b) => a.tier - b.tier || a.version - b.version);
      const seen = new Set<string>();
      const locations = ranked
        .map(({ location }) => location)
        .filter((location) => {
          const key = location.url.replace(/#.*$/, "").replace(/\/$/, "");
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .slice(0, MOST_OPEN_COPIES);
      if (locations.length === 0)
        run.record({ source: "openalex", url: shown, outcome: "no_location" });
      return locations;
    })();
    openAlexCopies.set(run, copies);
  }
  return copies;
}

const VERSIONS: readonly FullTextVersion[] = ["published", "accepted", "submitted"];

/**
 * OpenAlex's list of where a work is open. For a DOI whose publisher page is behind an anti-bot
 * check it still names the repository copies, accepted manuscripts and preprints. Asked by DOI, no
 * contact email needed; with one (or a key) it is sent as OpenAlex asks. Copies are ordered by what
 * is most likely to be served (a direct PDF, then a repository's page, then the publisher's own
 * page) and, within that, the published version before the accepted manuscript before the
 * submitted one. It is two sources so that the version of record wins: copies declared published
 * (or of no declared version) are asked before the DOI's own page, which can be rendered and may
 * ask the person; accepted manuscripts and preprints after it, and still before giving up.
 */
const openAlexCopiesOf = (id: "published" | "manuscripts"): Source => ({
  id: "openalex",
  needsDoi: true,
  async locate(run) {
    const locations = await openAlexLocations(run);
    return {
      locations: locations.filter(
        (location) =>
          (location.version === undefined || location.version === "published") ===
          (id === "published"),
      ),
    };
  },
});
const openAlexPublished = openAlexCopiesOf("published");
const openAlexManuscripts = openAlexCopiesOf("manuscripts");

const landingPage: Source = {
  id: "landing-page",
  needsDoi: true,
  interactive: true,
  async locate(run) {
    return { locations: [{ url: `https://doi.org/${run.doi}`, expect: "landing" }] };
  },
};

/** CORE aggregates repository copies; it needs a free key and comes last (#155). */
const core: Source = {
  id: "core",
  needsDoi: true,
  async locate(run) {
    const key = run.credentials.CORE_API_KEY;
    if (key === undefined) {
      run.record({
        source: "core",
        url: "https://api.core.ac.uk/",
        outcome: "skipped",
        detail: "no CORE key (CORE_API_KEY)",
      });
      return none;
    }
    const search = `https://api.core.ac.uk/v3/search/works?q=${encodeURIComponent(`doi:"${run.doi}"`)}&limit=5`;
    const response = await run.lookup("core", search, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    });
    if (response === undefined) return none;
    const locations = objects(parseJson(response.body).results)
      .map((r) => text(r.downloadUrl))
      .filter((u): u is string => u !== undefined)
      .map((url) => ({ url, expect: "pdf" as const }));
    if (locations.length === 0) run.record({ source: "core", url: search, outcome: "no_location" });
    return { locations };
  },
};

/** The order is the order of asking; the first source that stores a text ends the search. */
export const SOURCES: readonly Source[] = [
  metadata,
  arxiv,
  unpaywall,
  europepmc,
  pmc,
  crossref,
  elsevier,
  springernature,
  openAlexPublished,
  landingPage,
  openAlexManuscripts,
  core,
];
