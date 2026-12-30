/**
 * The forward-citation walk behind the Citations mode (ADR-0047 decisions 1 to 3).
 *
 * For each DOI of the library it asks OpenAlex for the works that cite it (`filter=cites:`), the same
 * filter `discover.expand` uses for its citations direction, but keyed, ranked by `cited_by_count`, capped
 * per article, bounded by its own request budget, and keeping a per-article failure list instead of
 * stopping on the first one. Reaching a work is never a relevance judgment.
 */
import { type HttpClient, type HttpResponse, openAlexUsedUp } from "@kinquiria/discovery";
import { type StoredWork, workKey } from "@kinquiria/harness";
import { ingestProviderJson } from "@kinquiria/library";

export const SELECT =
  "id,doi,title,authorships,publication_year,primary_location,cited_by_count,abstract_inverted_index,is_retracted";
/** Citing works kept per library article: the most cited first (ADR-0047 decision 2: 15 forward). */
export const DEFAULT_CAP = 15;

export interface Seed {
  readonly sourceId: string;
  readonly doi: string;
  readonly title: string;
}
export interface Failure {
  readonly sourceId: string;
  readonly doi: string;
  readonly reason: string;
}
export type WalkStatus = "read" | "failed" | "out_of_budget" | "refused";
export interface CitingFound {
  readonly work: StoredWork;
  /** The library articles this work was found citing. */
  readonly seeds: ReadonlySet<string>;
}
export interface WalkResult {
  readonly found: ReadonlyMap<string, CitingFound>;
  readonly status: WalkStatus;
  readonly detail?: string;
  readonly requests: number;
  readonly read: number;
  readonly capped: number;
  readonly failures: readonly Failure[];
}

const NO_GRANT = /^no network grant/;
const idOf = (value: string): string => value.replace(/^https?:\/\/openalex\.org\//i, "");

export interface WalkInput {
  readonly http: HttpClient;
  /** Without it the free answers of the day are used. */
  readonly apiKey?: string | undefined;
  readonly seeds: readonly Seed[];
  readonly budget: number;
  readonly cap?: number;
  readonly signal?: AbortSignal;
}

function url(params: Record<string, string>, apiKey: string | undefined): string {
  const out = new URL("https://api.openalex.org/works");
  for (const [name, value] of Object.entries(params)) out.searchParams.set(name, value);
  if (apiKey !== undefined) out.searchParams.set("api_key", apiKey);
  return out.toString();
}

class Stop extends Error {
  constructor(
    readonly status: WalkStatus,
    message: string,
  ) {
    super(message);
  }
}

export async function walkCiting(input: WalkInput): Promise<WalkResult> {
  const cap = input.cap ?? DEFAULT_CAP;
  const found = new Map<string, { work: StoredWork; seeds: Set<string> }>();
  const failures: Failure[] = [];
  let requests = 0;
  let read = 0;
  let capped = 0;
  const done = new Set<string>();
  const skipped = (seed: Seed, reason: string) => {
    failures.push({ sourceId: seed.sourceId, doi: seed.doi, reason });
    done.add(seed.sourceId);
  };

  async function get(
    address: string,
  ): Promise<{ results: unknown[]; count: number; body: string }> {
    if (requests >= input.budget)
      throw new Stop(
        "out_of_budget",
        `out of budget, ${requests} of ${input.budget} requests used`,
      );
    requests++;
    let response: HttpResponse;
    try {
      response = await input.http.get(address, { headers: { accept: "application/json" } });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Stop(
        NO_GRANT.test(message) ? "refused" : "failed",
        message.replace(/api_key=[^&\s]+/g, "api_key=***"),
      );
    }
    const usedUp = openAlexUsedUp(response, input.apiKey !== undefined);
    if (usedUp !== undefined) throw new Stop("failed", usedUp);
    if (response.status === 401 || response.status === 403)
      throw new Stop("failed", `OpenAlex refused the key (HTTP ${response.status})`);
    if (response.status === 429) throw new Stop("failed", "OpenAlex was rate-limited (HTTP 429)");
    if (response.status < 200 || response.status >= 300)
      throw new Error(`OpenAlex HTTP ${response.status}`);
    const parsed = JSON.parse(response.body) as { results?: unknown[]; meta?: { count?: number } };
    return {
      results: parsed.results ?? [],
      count: parsed.meta?.count ?? parsed.results?.length ?? 0,
      body: response.body,
    };
  }

  const ids = new Map<string, string>();
  let status: WalkStatus = "read";
  let detail: string | undefined;
  try {
    // Resolve the library's DOIs to OpenAlex ids, fifty to a request.
    for (let i = 0; i < input.seeds.length; i += 50) {
      const batch = input.seeds.slice(i, i + 50);
      // An HTTP error or unreadable body here ends the walk as a recorded failure, never a rejection.
      const page = await get(
        url(
          {
            filter: `doi:${batch.map((seed) => seed.doi).join("|")}`,
            per_page: "50",
            select: "id,doi",
          },
          input.apiKey,
        ),
      ).catch((error: unknown) => {
        if (error instanceof Stop) throw error;
        throw new Stop("failed", error instanceof Error ? error.message : String(error));
      });
      for (const node of page.results as { id?: string; doi?: string }[])
        if (typeof node.id === "string" && typeof node.doi === "string")
          ids.set(
            node.doi.toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, ""),
            idOf(node.id),
          );
    }
    for (const seed of input.seeds) {
      const id = ids.get(seed.doi.toLowerCase());
      if (id === undefined) {
        skipped(seed, "OpenAlex has no work with this DOI");
        continue;
      }
      try {
        const page = await get(
          url(
            {
              filter: `cites:${id}`,
              sort: "cited_by_count:desc",
              per_page: String(cap),
              select: SELECT,
            },
            input.apiKey,
          ),
        );
        const ingested = ingestProviderJson(page.body, { provider: "openalex" });
        if (ingested.problems.length > 0) throw new Error(ingested.problems.join("; "));
        for (const entry of ingested.entries) {
          const f = entry.fields;
          const key = workKey(f);
          const work: StoredWork = {
            key,
            ...Object.fromEntries(
              (
                ["title", "authors", "year", "doi", "arxiv", "abstract", "providerId"] as const
              ).flatMap((field) => (f[field] === undefined ? [] : [[field, f[field]]])),
            ),
            ...(f.container === undefined ? {} : { venue: f.container }),
            entry,
            format: ingested.format,
            adapterVersion: ingested.adapterVersion,
            payloadHash: ingested.payloadHash,
            provider: "openalex",
            foundBy: [],
          };
          const earlier = found.get(key);
          if (earlier) earlier.seeds.add(seed.sourceId);
          else found.set(key, { work, seeds: new Set([seed.sourceId]) });
        }
        read++;
        done.add(seed.sourceId);
        capped += Math.max(0, page.count - page.results.length);
      } catch (error) {
        if (error instanceof Stop) {
          throw error;
        }
        skipped(seed, error instanceof Error ? error.message : String(error));
      }
    }
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    status = error.status;
    detail = error.message;
  }
  // Every library article that was not reached is listed with the reason, never silently dropped.
  if (status !== "read") {
    const listed = new Set([...failures.map((failure) => failure.sourceId), ...done]);
    for (const seed of input.seeds)
      if (!listed.has(seed.sourceId))
        skipped(
          seed,
          status === "out_of_budget" ? "not read: out of budget" : `not read: ${detail ?? status}`,
        );
  }
  return {
    found,
    status,
    ...(detail === undefined ? {} : { detail }),
    requests,
    read,
    capped,
    failures,
  };
}
