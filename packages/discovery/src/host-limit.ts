/**
 * At most N requests in flight to any one host — ADR-0028 decision 5. Works are fetched in
 * parallel, but they share doi.org, Crossref, Unpaywall and often a publisher; many simultaneous
 * requests to one host bring 429s or get the person's address flagged as a bot. Requests to
 * different hosts never wait for each other.
 */
import type { HttpClient, HttpResponse } from "./http.js";

export function hostLimited(client: HttpClient, perHost = 2): HttpClient {
  const active = new Map<string, number>();
  const waiting = new Map<string, (() => void)[]>();
  const hostOf = (url: string) => {
    try {
      return new URL(url).host.toLowerCase();
    } catch {
      return url;
    }
  };
  const acquire = async (host: string) => {
    if ((active.get(host) ?? 0) < perHost) {
      active.set(host, (active.get(host) ?? 0) + 1);
      return;
    }
    await new Promise<void>((resolve) => {
      const queue = waiting.get(host) ?? [];
      queue.push(resolve);
      waiting.set(host, queue);
    });
  };
  const release = (host: string) => {
    const next = waiting.get(host)?.shift();
    // A waiter takes the freed slot directly, so the count stays as it is.
    if (next !== undefined) next();
    else active.set(host, (active.get(host) ?? 1) - 1);
  };
  const limited =
    (call: (url: string, init?: Parameters<HttpClient["get"]>[1]) => Promise<HttpResponse>) =>
    async (url: string, init?: Parameters<HttpClient["get"]>[1]) => {
      const host = hostOf(url);
      await acquire(host);
      try {
        return await call(url, init);
      } finally {
        release(host);
      }
    };
  return {
    get: limited((url, init) => client.get(url, init)),
    ...(client.getBytes === undefined
      ? {}
      : {
          getBytes: limited((url, init) =>
            (client.getBytes as NonNullable<HttpClient["getBytes"]>)(url, init),
          ),
        }),
  };
}

/** What the spacing needs of a clock; `Clock` in `discover.ts` has this shape. */
interface SpacingClock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

interface HostSpacing {
  last: number | undefined;
  chain: Promise<void>;
}

const spacings = new WeakMap<SpacingClock, Map<string, HostSpacing>>();

/**
 * Wait until `minIntervalMs` has passed since the last request to this host, then stamp the time.
 * The record belongs to the clock, so every run in the process on that clock shares it: two searches
 * in a row respect a provider's interval, and two providers on one host never send together. The
 * first request ever to a host does not wait. Callers on one host queue behind each other; hosts
 * never wait for each other.
 */
export function spaceRequest(
  clock: SpacingClock,
  url: string,
  minIntervalMs: number | undefined,
  signal?: AbortSignal,
): Promise<void> {
  let hosts = spacings.get(clock);
  if (hosts === undefined) {
    hosts = new Map();
    spacings.set(clock, hosts);
  }
  let host: string;
  try {
    host = new URL(url).host.toLowerCase();
  } catch {
    host = url;
  }
  const entry = hosts.get(host) ?? { last: undefined, chain: Promise.resolve() };
  hosts.set(host, entry);
  const turn = entry.chain.then(async () => {
    signal?.throwIfAborted();
    if (entry.last !== undefined && minIntervalMs !== undefined) {
      const wait = minIntervalMs - (clock.now() - entry.last);
      if (wait > 0) await clock.sleep(wait);
    }
    // A cancel that came while this request waited its turn: it is not sent, and the host's turn is not spent.
    signal?.throwIfAborted();
    entry.last = clock.now();
  });
  entry.chain = turn.catch(() => undefined);
  return turn;
}
