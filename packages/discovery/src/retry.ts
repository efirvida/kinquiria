/**
 * One request to a provider, waited for: spaced from the last one to its host, and asked again a few times when the
 * provider is busy or does not answer. Every provider is asked through this.
 */
import { spaceRequest } from "./host-limit.js";
import { BudgetExceededError, type HttpClient, type HttpResponse } from "./http.js";

/** Time a run reads and waits on; tests replace it so no test sleeps. */
export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

/** One clock for the process: the spacing between requests to a host is kept with it. */
export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** Attempts per request: the first plus three retries. */
const MAX_ATTEMPTS = 4;
const BACKOFF_BASE_MS = 1000;
const BACKOFF_CAP_MS = 30_000;
const RETRYABLE = new Set([429, 502, 503, 504]);

/** `Retry-After` is seconds or an HTTP date; a date is read against the run's clock. */
function waitFor(response: HttpResponse | undefined, attempt: number, now: number): number {
  const backoff = Math.min(BACKOFF_BASE_MS * 2 ** attempt, BACKOFF_CAP_MS);
  const header = response?.headers["retry-after"]?.trim();
  if (header === undefined || header === "") return backoff;
  const seconds = Number(header);
  if (Number.isFinite(seconds))
    return seconds > 0 ? Math.min(seconds * 1000, BACKOFF_CAP_MS) : backoff;
  const date = Date.parse(header);
  if (Number.isNaN(date)) return backoff;
  return date - now > 0 ? Math.min(date - now, BACKOFF_CAP_MS) : backoff;
}

/**
 * The provider's answer, whatever its status. Throws what the last attempt threw, a `BudgetExceededError` at once, and
 * the reason of `signal` when it is aborted.
 */
export async function getWithRetry(input: {
  readonly http: HttpClient;
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly minIntervalMs?: number | undefined;
  readonly clock: Clock;
  readonly signal?: AbortSignal | undefined;
}): Promise<HttpResponse> {
  const { http, url, headers, minIntervalMs, clock, signal } = input;
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    await spaceRequest(clock, url, minIntervalMs, signal);
    const last = attempt === MAX_ATTEMPTS - 1;
    let response: HttpResponse | undefined;
    try {
      response = await http.get(url, {
        ...(headers ? { headers } : {}),
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      signal?.throwIfAborted();
      if (last || error instanceof BudgetExceededError) throw error;
    }
    if (response !== undefined && (last || !RETRYABLE.has(response.status))) return response;
    await clock.sleep(waitFor(response, attempt, clock.now()));
  }
}
