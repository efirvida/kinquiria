/** The only way providers are reached: an injectable client, so tests never touch the network. */

export interface HttpResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface HttpClient {
  get(
    url: string,
    init?: { readonly headers?: Readonly<Record<string, string>>; readonly signal?: AbortSignal },
  ): Promise<HttpResponse>;
}

export class BudgetExceededError extends Error {
  constructor(readonly limit: number) {
    super(`request budget of ${limit} exhausted`);
  }
}

/** Wrap a client so it makes at most `limit` requests. */
export function budgeted(client: HttpClient, limit: number): HttpClient {
  let used = 0;
  return {
    get(url, init) {
      if (used >= limit) return Promise.reject(new BudgetExceededError(limit));
      used++;
      return client.get(url, init);
    },
  };
}

/**
 * Recorded responses. A key is a hostname, or a hostname followed by a path prefix; the longest
 * matching key answers, and anything else is a 404 saying nothing was recorded.
 */
export function recordedHttp(recordings: Readonly<Record<string, HttpResponse>>): HttpClient {
  return {
    async get(url) {
      const parsed = new URL(url);
      const target = `${parsed.hostname}${parsed.pathname}`;
      const key = Object.keys(recordings)
        .filter((candidate) => target.startsWith(candidate))
        .sort((a, b) => b.length - a.length)[0];
      return (
        (key === undefined ? undefined : recordings[key]) ?? {
          status: 404,
          headers: {},
          body: "no recording",
        }
      );
    },
  };
}

/** The real client, over the global `fetch`. Never used by tests. */
export function fetchHttp(
  options: { readonly timeoutMs?: number; readonly userAgent?: string } = {},
): HttpClient {
  return {
    async get(url, init) {
      const signal = AbortSignal.any([
        AbortSignal.timeout(options.timeoutMs ?? 20_000),
        ...(init?.signal ? [init.signal] : []),
      ]);
      const response = await fetch(url, {
        headers: {
          ...(options.userAgent ? { "user-agent": options.userAgent } : {}),
          ...init?.headers,
        },
        signal,
      });
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      };
    },
  };
}
