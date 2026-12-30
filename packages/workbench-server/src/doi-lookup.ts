/**
 * What the metadata providers know about one DOI (ADR-0010 decision 2): Crossref first, as the DOI's own
 * registry, then OpenAlex, which knows DOIs of other agencies, and last the agency itself through doi.org, which knows what
 * neither has: data sets, programs, theses (ADR-0028 decision 7). Only the fields the library stores come
 * back, and a record that does not know a field leaves it absent (ADR-0005). Nothing is written here; the
 * editor offers the answer to a person (S14) and enrichment records it (`enrichment.ts`).
 */
import { type HttpClient, lookupCrossrefWork, lookupDoiRecord } from "@kinquiria/discovery";
import {
  type EnrichedPerson,
  type EnrichmentCoverage,
  INBOX_FIELDS,
  ingestCslJson,
  ingestProviderJson,
  normalizeIdentifier,
  noticeKind,
  type WorkNotice,
} from "@kinquiria/library";
import { type MethodError, refusal } from "./errors.js";
import type { Methods } from "./methods.js";

export type LookupFields = Methods["imports.lookupDoi"]["result"]["fields"];
export type LookupProvider = Methods["imports.lookupDoi"]["result"]["providers"][number];

/**
 * The fields the library model stores, and only those (S14). One rule for the inbox list and for a
 * provider's answer, so neither can present a field the model does not hold.
 */
export function storedFields(source: Record<string, unknown>): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const name of INBOX_FIELDS) {
    const value = source[name];
    if (
      typeof value === "string" ||
      (Array.isArray(value) && value.every((item) => typeof item === "string"))
    )
      fields[name] = value;
  }
  return fields;
}

/** What a record does not know stays absent: an empty value is not an answer. */
function knownFields(source: Record<string, unknown>): LookupFields {
  const fields = storedFields(source);
  for (const [name, value] of Object.entries(fields)) {
    const empty =
      typeof value === "string" ? value.trim() === "" : Array.isArray(value) && value.length === 0;
    if (empty) delete fields[name];
  }
  return fields as LookupFields;
}

export const providerName = (provider: LookupProvider) =>
  ({ crossref: "Crossref", openalex: "OpenAlex", doi: "doi.org" })[provider];

/** The build may not go online: what every lookup of a DOI says then. */
export const noNetworkGrant = (): MethodError =>
  refusal("network_not_granted", "this build has no network grant; online lookup is unavailable");

/** Every client without a network grant refuses with this phrase; it is never a "nothing found". */
const NO_NETWORK = /no network grant/i;

/**
 * One provider's answer as the fields the library stores, read through the adapter that reads provider
 * payloads. `undefined` when the record holds none of them; what went wrong is reported in `problems`.
 */
function providerFields(
  payload: string,
  provider: LookupProvider,
  problems: string[],
): { readonly fields: LookupFields; readonly people: readonly EnrichedPerson[] } | undefined {
  const ingested =
    provider === "doi" ? ingestCslJson(payload) : ingestProviderJson(payload, { provider });
  for (const problem of ingested.problems) problems.push(`${providerName(provider)}: ${problem}`);
  const entry = ingested.entries[0];
  if (entry === undefined) return undefined;
  const fields = knownFields(entry.fields as Record<string, unknown>);
  if (Object.keys(fields).length === 0) return undefined;
  const { authors = [], authorDetails = [] } = entry.fields;
  const people = authors.flatMap((name, index): EnrichedPerson[] => {
    const { orcid, openalex, affiliations = [] } = authorDetails[index] ?? {};
    if (orcid === undefined && openalex === undefined && affiliations.length === 0) return [];
    return [
      {
        position: index + 1,
        name,
        ...(orcid === undefined ? {} : { orcid }),
        ...(openalex === undefined ? {} : { openalex }),
        ...(affiliations.length === 0
          ? {}
          : { affiliations: affiliations.map(({ name: text, ...rest }) => ({ text, ...rest })) }),
      },
    ];
  });
  return { fields, people };
}

/** The works OpenAlex answers a filter with, and the answer as it came. */
async function openAlexWorks(
  filter: string,
  http: HttpClient,
  options: { readonly perPage?: number; readonly select?: string } = {},
): Promise<
  | { status: "found"; body: string; works: readonly Record<string, unknown>[] }
  | { status: "not_found" | "failed"; detail: string }
> {
  const url = new URL("https://api.openalex.org/works");
  url.searchParams.set("filter", filter);
  url.searchParams.set("per_page", String(options.perPage ?? 1));
  if (options.select !== undefined) url.searchParams.set("select", options.select);
  let response: Awaited<ReturnType<HttpClient["get"]>>;
  try {
    response = await http.get(url.toString(), { headers: { accept: "application/json" } });
  } catch (error) {
    return { status: "failed", detail: (error as Error).message };
  }
  const unknown = { status: "not_found", detail: "OpenAlex does not know this DOI" } as const;
  if (response.status === 404) return unknown;
  if (response.status < 200 || response.status >= 300)
    return { status: "failed", detail: `HTTP ${response.status}` };
  let parsed: unknown;
  try {
    parsed = JSON.parse(response.body);
  } catch {
    return { status: "failed", detail: "the answer is not JSON" };
  }
  const works = (parsed as { results?: unknown }).results;
  return Array.isArray(works) && works.length > 0
    ? { status: "found", body: response.body, works }
    : unknown;
}

/**
 * OpenAlex holds DOIs registered with other agencies too (DataCite, for instance). One work, by DOI, read
 * through the same adapter that reads its result pages, so a field means the same thing in both answers.
 */
const lookupOpenAlexDoi = (doi: string, http: HttpClient) => openAlexWorks(`doi:${doi}`, http);

export type ListLookup<T> =
  | { readonly status: "answered"; readonly found: T }
  | { readonly status: "no_grant" }
  | { readonly status: "unreachable"; readonly reason: string };

const unanswered = (detail: string): Exclude<ListLookup<never>, { status: "answered" }> =>
  NO_NETWORK.test(detail)
    ? { status: "no_grant" }
    : { status: "unreachable", reason: `OpenAlex: ${detail}` };

/** How many DOIs one question names: OpenAlex takes 50 values joined with "|". */
export const COUNT_BATCH = 50;

/** How often OpenAlex counts each DOI cited. A DOI it does not know has no entry, which is not zero. */
export async function lookupCitationCounts(
  dois: readonly string[],
  http: HttpClient,
): Promise<ListLookup<ReadonlyMap<string, number>>> {
  const counts = new Map<string, number>();
  // A comma or a bar means something else inside a filter.
  const plain = dois.filter((doi) => !/[,|]/.test(doi));
  if (plain.length === 0) return { status: "answered", found: counts };
  const answer = await openAlexWorks(`doi:${plain.join("|")}`, http, {
    perPage: COUNT_BATCH,
    select: "doi,cited_by_count",
  });
  if (answer.status === "failed") return unanswered(answer.detail);
  for (const work of answer.status === "found" ? answer.works : []) {
    const doi = normalizeIdentifier("doi", String(work.doi ?? ""))?.value;
    const count = work.cited_by_count;
    if (doi !== undefined && Number.isInteger(count)) counts.set(doi, count as number);
  }
  return { status: "answered", found: counts };
}

/** The DOI OpenAlex holds for a work named by its PubMed or its own number. */
export async function doiByNumber(
  scheme: "pmid" | "openalex",
  value: string,
  http: HttpClient,
): Promise<ListLookup<string | undefined>> {
  const answer = await openAlexWorks(`${scheme}:${value}`, http, { select: "doi" });
  if (answer.status === "failed") return unanswered(answer.detail);
  return {
    status: "answered",
    found:
      answer.status === "found"
        ? normalizeIdentifier("doi", String(answer.works[0]?.doi ?? ""))?.value
        : undefined,
  };
}

/** The providers asked, in order, and what each said (ADR-0010 decision 3). */
interface Asked {
  readonly providers: readonly LookupProvider[];
  readonly coverage: readonly EnrichmentCoverage[];
  /** A provider that answered with something unusable. It is never read as "nothing found". */
  readonly problems: readonly string[];
}

export type DoiLookup =
  | (Asked & {
      readonly status: "found";
      readonly provider: LookupProvider;
      readonly fields: LookupFields;
      /** The ORCID and the affiliations it states of the authors. */
      readonly people: readonly EnrichedPerson[];
    })
  | (Asked & { readonly status: "nothing_found" })
  /** Nobody answered and at least one provider could not be reached. */
  | (Asked & { readonly status: "unreachable"; readonly reason: string })
  /** The build has no network grant: nothing was asked. */
  | { readonly status: "no_grant" }
  | { readonly status: "invalid" };

/** The DOI a source states, if it states one. */
export const doiOf = (source: {
  readonly externalIds: readonly { scheme: string; value: string }[];
}) => source.externalIds.find((assertion) => assertion.scheme === "doi")?.value;

type Answer =
  | { readonly status: "found"; readonly body: string }
  | { readonly status: "not_found" | "failed" | "invalid"; readonly detail: string };
/** Who is asked about a DOI, one after the other until one knows it, each with its answer as its adapter reads it. */
const IN_ORDER: readonly {
  readonly provider: LookupProvider;
  readonly ask: (doi: string, http: HttpClient) => Promise<Answer>;
}[] = [
  {
    provider: "crossref",
    async ask(doi, http) {
      const answer = await lookupCrossrefWork(doi, http);
      return answer.status === "found"
        ? { status: "found", body: JSON.stringify({ message: { items: [answer.work] } }) }
        : answer;
    },
  },
  { provider: "openalex", ask: (doi, http) => lookupOpenAlexDoi(doi, http) },
  {
    provider: "doi",
    async ask(doi, http) {
      const answer = await lookupDoiRecord(doi, http);
      return answer.status === "found"
        ? { status: "found", body: JSON.stringify([answer.work]) }
        : answer;
    },
  },
];

/** `doi` is already normal: lower case, without a resolver prefix. */
export async function lookupDoiFields(doi: string, network: HttpClient): Promise<DoiLookup> {
  const problems: string[] = [];
  const failures: string[] = [];
  const providers: LookupProvider[] = [];
  const coverage: EnrichmentCoverage[] = [];
  const asked = (): Asked => ({ providers, coverage, problems });
  for (const { provider, ask } of IN_ORDER) {
    providers.push(provider);
    const said = (outcome: EnrichmentCoverage["outcome"], detail?: string) =>
      coverage.push({
        provider: providerName(provider),
        outcome,
        ...(detail === undefined ? {} : { detail }),
      });
    const record = await ask(doi, network);
    if (record.status === "invalid") return { status: "invalid" };
    if (record.status === "found") {
      const answer = providerFields(record.body, provider, problems);
      if (answer !== undefined) {
        said("answered");
        return { status: "found", provider, ...answer, ...asked() };
      }
      const none = "the record holds none of the library's fields";
      said("answered", none);
      problems.push(`${providerName(provider)}: ${none}`);
    } else if (record.status === "failed") {
      if (NO_NETWORK.test(record.detail)) return { status: "no_grant" };
      failures.push(`${providerName(provider)}: ${record.detail}`);
      said("failed", record.detail);
    } else said("not_found", record.detail);
  }

  return failures.length > 0
    ? { status: "unreachable", reason: failures.join("; "), ...asked() }
    : { status: "nothing_found", ...asked() };
}

const dayOf = (value: unknown): string | undefined => {
  const [parts] = (value as { "date-parts"?: unknown[][] } | undefined)?.["date-parts"] ?? [];
  const [year, month, day] = (parts ?? []) as number[];
  return [year, month, day].every((part) => typeof part === "number")
    ? [year, month, day].map((part) => String(part).padStart(2, "0")).join("-")
    : undefined;
};

export type RetractionLookup =
  | {
      readonly status: "answered";
      readonly answers: readonly {
        readonly provider: LookupProvider;
        readonly reported: boolean;
        readonly on?: string;
        readonly notice?: string;
        readonly notices?: readonly WorkNotice[];
      }[];
    }
  /** Neither knows the DOI. */
  | { readonly status: "not_found" }
  /** Nobody answered and at least one could not be reached. It is never "nothing was reported". */
  | { readonly status: "failed"; readonly reason: string }
  | { readonly status: "no_grant" };

/** Publishers also write it before the title, and some send no other word of it: 13 of the 40 that had no notice (ADR-0020). */
const SAID_IN_TITLE = /^\W*(?:retracted|withdrawn)(?: article)?\s*:/i;
const saidInTitle = ({ title }: Record<string, unknown>): boolean =>
  SAID_IN_TITLE.test(`${(Array.isArray(title) ? title[0] : title) ?? ""}`);

/**
 * What Crossref and OpenAlex say about the retraction of one DOI (ADR-0020). Both are asked, since they can disagree and
 * the person sees who says what. Crossref names the notice in `updated-by`, with its type and its day, beside the
 * corrections of the same work (seen in live answers of 2026-12-24 and 2026-12-26). A work its journal withdrew or removed is
 * reported like a retracted one; new versions and editions are not notices about it.
 */
export async function checkRetraction(doi: string, http: HttpClient): Promise<RetractionLookup> {
  const answers: Extract<RetractionLookup, { status: "answered" }>["answers"][number][] = [];
  const failures: string[] = [];
  const crossref = await lookupCrossrefWork(doi, http);
  if (crossref.status === "found") {
    const updates = crossref.work["updated-by"];
    const all = (Array.isArray(updates) ? (updates as Record<string, unknown>[]) : []).map(
      (update) => ({
        kind: noticeKind(update?.type),
        ...(typeof update?.DOI === "string" ? { doi: update.DOI } : {}),
        on: dayOf(update?.updated),
      }),
    );
    const notice = all.find(({ kind }) => kind === "retraction");
    const on = notice?.on;
    const notices = all.flatMap(({ kind, on: day, ...rest }) =>
      kind === undefined || kind === "retraction"
        ? []
        : [{ kind, ...rest, ...(day === undefined ? {} : { on: day }) }],
    );
    answers.push({
      provider: "crossref",
      reported: notice !== undefined || saidInTitle(crossref.work),
      ...(on === undefined ? {} : { on }),
      ...(notice?.doi === undefined ? {} : { notice: notice.doi }),
      ...(notices.length === 0 ? {} : { notices }),
    });
  } else if (crossref.status === "failed") {
    if (NO_NETWORK.test(crossref.detail)) return { status: "no_grant" };
    failures.push(`Crossref: ${crossref.detail}`);
  }
  const openalex = await lookupOpenAlexDoi(doi, http);
  if (openalex.status === "found") {
    const [work] = openalex.works;
    if (typeof work?.is_retracted === "boolean")
      answers.push({ provider: "openalex", reported: work.is_retracted });
  } else if (openalex.status === "failed") {
    if (NO_NETWORK.test(openalex.detail)) return { status: "no_grant" };
    failures.push(`OpenAlex: ${openalex.detail}`);
  }
  if (answers.length > 0) return { status: "answered", answers };
  return failures.length > 0
    ? { status: "failed", reason: failures.join("; ") }
    : { status: "not_found" };
}

/** A list of works one provider answers with, read through the same adapter as a DOI's record. */
export async function lookupProviderList(
  provider: Exclude<LookupProvider, "doi">,
  url: URL,
  network: HttpClient,
): Promise<
  | { readonly status: "found"; readonly works: readonly LookupFields[] }
  | { readonly status: "no_grant" }
  | { readonly status: "unreachable"; readonly reason: string }
> {
  const failed = (detail: string) =>
    NO_NETWORK.test(detail)
      ? ({ status: "no_grant" } as const)
      : ({ status: "unreachable", reason: `${providerName(provider)}: ${detail}` } as const);
  try {
    const response = await network.get(url.toString(), { headers: { accept: "application/json" } });
    if (response.status === 404) return { status: "found", works: [] };
    if (response.status < 200 || response.status >= 300) return failed(`HTTP ${response.status}`);
    const { entries } = ingestProviderJson(response.body, { provider });
    return {
      status: "found",
      works: entries.map((entry) => knownFields(entry.fields as Record<string, unknown>)),
    };
  } catch (error) {
    return failed((error as Error).message);
  }
}
