/** DOI registration, not landing-page availability or relevance. Failures never hide a work. */

import { setTimeout as delay } from "node:timers/promises";
import { layoutRelative } from "@kinquiria/core";
import type { HttpClient } from "@kinquiria/discovery";
import {
  type DoiChecks,
  type NewRun,
  type RejectedWork,
  readDoiCache,
  workKey,
  writeDoiCache,
} from "./discover-store.js";
import { assertLedgerTree, workspacePath } from "./pdf.js";

/** The most DOI registration checks one search or walk may send; the rest stay unverified and are counted. */
export const DOI_CHECK_BUDGET = 200;
export const VERIFIED_PROVIDERS: readonly string[] = ["openalex"];
export type DoiStatus = "valid" | "not_found" | "unverified";
interface Options {
  readonly http: HttpClient;
  readonly workspace: string;
  readonly now?: () => Date;
  readonly concurrency?: number;
  readonly signal?: AbortSignal;
  readonly maxChecks?: number;
  /** Deterministic waiting seam. Production waits are abortable. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}
const normalize = (doi: string) => workKey({ doi }).slice(4);

export async function verifyDois(
  dois: readonly string[],
  options: Options,
): Promise<Map<string, DoiStatus>> {
  return (await verifyDoisDetailed(dois, options)).statuses;
}

/** As `verifyDois`, and what the checks did: a budget of `maxChecks` requests, the rest left unverified. */
export async function verifyDoisDetailed(
  dois: readonly string[],
  options: Options,
): Promise<{ statuses: Map<string, DoiStatus>; checks: DoiChecks }> {
  const { workspace, http, signal, concurrency = 6, maxChecks = DOI_CHECK_BUDGET } = options;
  if (!Number.isInteger(concurrency) || concurrency < 1)
    throw new Error("concurrency must be a positive integer");
  if (!Number.isInteger(maxChecks) || maxChecks < 0)
    throw new Error("maxChecks must be a non-negative integer");
  const checkPath = () =>
    assertLedgerTree(workspace, workspacePath(workspace, layoutRelative("discover", "doi")));
  checkPath();
  const now = (options.now ?? (() => new Date()))().getTime();
  const result = new Map<string, DoiStatus>(dois.map((doi) => [normalize(doi), "unverified"]));
  const todo: string[] = [];
  let cachedCount = 0;
  let skipped = 0;
  let checked = 0;
  for (const doi of result.keys()) {
    const cached = readDoiCache(workspace, doi);
    if (
      cached &&
      (cached.status === "valid" || cached.status === "not_found") &&
      Number.isFinite(cached.ts) &&
      now >= cached.ts &&
      now - cached.ts < (cached.status === "valid" ? 90 : 3) * 86400000
    ) {
      result.set(doi, cached.status);
      cachedCount++;
    } else if (todo.length < maxChecks) todo.push(doi);
    else skipped++;
  }
  const sleep =
    options.sleep ??
    ((ms: number, until?: AbortSignal) => delay(ms, undefined, until ? { signal: until } : {}));
  let gate = Promise.resolve();
  let next = 0;
  async function worker() {
    for (;;) {
      const doi = todo[next++];
      if (doi === undefined || signal?.aborted) return;
      checked++;
      for (let retry = 0; retry <= 3; retry++) {
        try {
          await gate;
          if (signal?.aborted) return;
          const timeout = AbortSignal.timeout(20000);
          const until = signal ? AbortSignal.any([signal, timeout]) : timeout;
          // Race even injected clients that ignore AbortSignal; fetchHttp also cancels its transport.
          let listener: (() => void) | undefined;
          const response = await Promise.race([
            http.get(`https://doi.org/api/handles/${encodeURIComponent(doi)}`, {
              headers: { accept: "application/json" },
              signal: until,
            }),
            new Promise<never>((_resolve, reject) => {
              listener = () => reject(until.reason);
              until.addEventListener("abort", listener, { once: true });
            }),
          ]).finally(() => {
            if (listener) until.removeEventListener("abort", listener);
          });
          if (response.status === 429 && retry < 3) {
            const header = response.headers["retry-after"];
            const seconds = header === undefined ? NaN : Number(header);
            const requested = Number.isFinite(seconds)
              ? seconds * 1000
              : Date.parse(header ?? "") - now;
            const wait = Math.max(
              0,
              Math.min(60000, Number.isFinite(requested) ? requested : 1000 * 2 ** retry),
            );
            gate = gate.then(() => sleep(wait, signal));
            continue;
          }
          const body = JSON.parse(response.body) as { responseCode?: unknown };
          const status =
            response.status === 200 && (body.responseCode === 1 || body.responseCode === 200)
              ? "valid"
              : response.status === 404 && body.responseCode === 100
                ? "not_found"
                : "unverified";
          result.set(doi, status);
          if (status !== "unverified") {
            checkPath();
            writeDoiCache(workspace, doi, { status, ts: now });
          }
          break;
        } catch {
          // Offline refusal, cancellation, timeout and unreadable responses are not negative evidence.
          break;
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
  return {
    statuses: result,
    checks: {
      requested: result.size,
      cached: cachedCount,
      checked,
      skipped,
      unverified: [...result.values()].filter((status) => status === "unverified").length,
    },
  };
}

type Work = NewRun["queries"][number]["works"][number];
/** Apply one batch-wide provider decision, so a Crossref sibling proves registration before any check. */
export async function verifyDiscoverWorks(works: readonly Work[], options: Options) {
  const proven = new Set(
    works.filter((w) => w.provider === "crossref" && w.doi).map((w) => normalize(w.doi as string)),
  );
  const required = new Set(
    works
      .filter((w) => VERIFIED_PROVIDERS.includes(w.provider) && w.doi)
      .map((w) => normalize(w.doi as string)),
  );
  const { statuses, checks: doiChecks } = await verifyDoisDetailed(
    [...required].filter((doi) => !proven.has(doi)),
    options,
  );
  const rejected: RejectedWork[] = [];
  const kept: Work[] = [];
  for (const work of works) {
    const doi = work.doi === undefined ? undefined : normalize(work.doi);
    const status =
      doi === undefined || proven.has(doi) || !required.has(doi)
        ? "valid"
        : (statuses.get(doi) ?? "unverified");
    if (status === "not_found" && doi !== undefined) {
      if (!rejected.some((item) => item.doi === doi))
        rejected.push({
          doi,
          provider: work.provider,
          reason: "doi_not_found",
          ...(work.title === undefined ? {} : { title: work.title }),
          ...(work.year === undefined ? {} : { year: work.year }),
          ...(work.venue === undefined ? {} : { venue: work.venue }),
        });
    } else
      kept.push({
        ...work,
        ...(status === "unverified" ? { doiStatus: "unverified" as const } : {}),
      });
  }
  return { works: kept, rejected, doiChecks };
}
