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

/** Redirects followed for one request. */
export const MAX_REDIRECTS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

interface StoredCookie {
  readonly value: string;
  readonly secure: boolean;
}

/**
 * Session cookies for same-host redirect chains: some hosts set a cookie on the first answer and
 * refuse the redirect target without it. Held in memory for the life of one client, keyed by the
 * exact host that set it (a `Domain` attribute is ignored, so a cookie is never offered to another
 * host or a sibling subdomain), never written anywhere, never read from a browser.
 */
function cookieJar() {
  const byHost = new Map<string, Map<string, StoredCookie>>();
  return {
    header(url: URL): string | undefined {
      const cookies = [...(byHost.get(url.host) ?? [])]
        .filter(([, cookie]) => !cookie.secure || url.protocol === "https:")
        .map(([name, cookie]) => `${name}=${cookie.value}`);
      return cookies.length === 0 ? undefined : cookies.join("; ");
    },
    store(url: URL, setCookies: readonly string[]) {
      for (const line of setCookies) {
        const [pair = "", ...attributes] = line.split(";").map((part) => part.trim());
        const equals = pair.indexOf("=");
        if (equals < 1) continue;
        const name = pair.slice(0, equals);
        const attribute = (key: string) =>
          attributes.find((a) => a.toLowerCase().startsWith(`${key}=`))?.slice(key.length + 1);
        const maxAge = attribute("max-age");
        const expires = attribute("expires");
        const gone =
          (maxAge !== undefined && Number(maxAge) <= 0) ||
          (maxAge === undefined && expires !== undefined && Date.parse(expires) <= Date.now());
        const cookies = byHost.get(url.host) ?? new Map<string, StoredCookie>();
        if (gone) cookies.delete(name);
        else
          cookies.set(name, {
            value: pair.slice(equals + 1),
            secure: attributes.some((a) => a.toLowerCase() === "secure"),
          });
        byHost.set(url.host, cookies);
      }
    },
  };
}

/**
 * The real client, over `fetch` (the global one unless a test gives its own). It says what it is
 * (`userAgent`) and is never made to look like a browser. Redirects are followed here, at most
 * `MAX_REDIRECTS`, so cookies stay with the host that set them and a request's own headers (a key)
 * are not carried to another host.
 */
export function fetchHttp(
  options: {
    readonly timeoutMs?: number;
    readonly userAgent?: string;
    readonly fetch?: typeof fetch;
  } = {},
): HttpClient {
  const jar = cookieJar();
  const send = options.fetch ?? fetch;
  const request = async (
    start: string,
    init?: { readonly headers?: Readonly<Record<string, string>>; readonly signal?: AbortSignal },
  ): Promise<{ response: Response; url: string }> => {
    const signal = AbortSignal.any([
      AbortSignal.timeout(options.timeoutMs ?? 20_000),
      ...(init?.signal ? [init.signal] : []),
    ]);
    let url = new URL(start);
    let headers: Record<string, string> = {
      ...(options.userAgent ? { "user-agent": options.userAgent } : {}),
      ...init?.headers,
    };
    for (let redirects = 0; ; redirects++) {
      const cookie = jar.header(url);
      const response = await send(url, {
        headers: { ...headers, ...(cookie ? { cookie } : {}) },
        redirect: "manual",
        signal,
      });
      jar.store(url, response.headers.getSetCookie());
      const location = response.headers.get("location");
      if (!REDIRECTS.has(response.status) || location === null)
        return { response, url: url.toString() };
      await response.body?.cancel();
      if (redirects >= MAX_REDIRECTS) throw new Error(`more than ${MAX_REDIRECTS} redirects`);
      const next = new URL(location, url);
      if (next.protocol !== "http:" && next.protocol !== "https:")
        throw new Error(`redirected to a ${next.protocol} address`);
      // Keys and tokens in the request's headers belong to the host they were meant for.
      if (next.host !== url.host)
        headers = Object.fromEntries(
          Object.entries(headers).filter(([name]) =>
            ["accept", "user-agent"].includes(name.toLowerCase()),
          ),
        );
      url = next;
    }
  };
  return {
    async get(url, init) {
      const { response, url: at } = await request(url, init);
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
        url: at,
      };
    },
    async getBytes(url, init) {
      const { response, url: at } = await request(url, init);
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: "",
        bytes: new Uint8Array(await response.arrayBuffer()),
        url: at,
      };
    },
  };
}
