/** The only way providers are reached: an injectable client, so tests never touch the network. */

export interface HttpResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  /** The raw bytes, present on responses from `getBytes`. */
  readonly bytes?: Uint8Array;
  /** The address that answered, after redirects, when the client knows it. */
  readonly url?: string;
}

export interface HttpClient {
  get(
    url: string,
    init?: { readonly headers?: Readonly<Record<string, string>>; readonly signal?: AbortSignal },
  ): Promise<HttpResponse>;
  /** Like `get`, for content that must not be decoded as text (PDF). Optional: text-only clients omit it. */
  getBytes?(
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
    ...(client.getBytes === undefined
      ? {}
      : {
          getBytes(url, init) {
            if (used >= limit) return Promise.reject(new BudgetExceededError(limit));
            used++;
            return (client.getBytes as NonNullable<HttpClient["getBytes"]>)(url, init);
          },
        }),
  };
}

/**
 * Recorded responses. A key is a hostname, or a hostname followed by a path prefix; the longest
 * matching key answers, and anything else is a 404 saying nothing was recorded.
 */
export function recordedHttp(recordings: Readonly<Record<string, HttpResponse>>): HttpClient {
  const answer = (url: string): HttpResponse => {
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
  };
  return {
    async get(url) {
      return answer(url);
    },
    async getBytes(url) {
      const response = answer(url);
      return { ...response, bytes: response.bytes ?? Buffer.from(response.body, "utf8") };
    },
  };
}

/** The real client, over the global `fetch`. Never used by tests. */
export function fetchHttp(
  options: { readonly timeoutMs?: number; readonly userAgent?: string } = {},
): HttpClient {
  const request = async (
    url: string,
    init?: { readonly headers?: Readonly<Record<string, string>>; readonly signal?: AbortSignal },
  ) => {
    const signal = AbortSignal.any([
      AbortSignal.timeout(options.timeoutMs ?? 20_000),
      ...(init?.signal ? [init.signal] : []),
    ]);
    return fetch(url, {
      headers: {
        ...(options.userAgent ? { "user-agent": options.userAgent } : {}),
        ...init?.headers,
      },
      signal,
    });
  };
  return {
    async get(url, init) {
      const response = await request(url, init);
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
        ...(response.url ? { url: response.url } : {}),
      };
    },
    async getBytes(url, init) {
      const response = await request(url, init);
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: "",
        bytes: new Uint8Array(await response.arrayBuffer()),
        ...(response.url ? { url: response.url } : {}),
      };
    },
  };
}
