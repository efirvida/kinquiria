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

/** Redirects followed for one request: an open PDF of a large publisher takes six, by its page of sessions. */
export const MAX_REDIRECTS = 10;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

interface StoredCookie {
  readonly name: string;
  readonly value: string;
  readonly secure: boolean;
  /** The host that set it, with its port; or, with `within`, the domain it gave the cookie to. */
  readonly of: string;
  readonly within: boolean;
}

/** "co.uk", "edu.au": names under which different owners register, so no cookie is for all of them. */
const SHARED =
  /^(?:[^.]+|(?:ac|co|com|edu|gob|gov|gouv|govt|mil|ne|net|nom|or|org|sch)\.[a-z]{2})$/;
const isIn = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/**
 * Session cookies for redirect chains: some hosts set a cookie on the first answer and refuse the redirect target without it.
 * A cookie goes back to the host that set it, and, when it says a `Domain` of that host, to the other hosts of that domain:
 * a publisher opens the session in one host and serves the file from another, and without its cookie it sends the client round
 * for ever. Held in memory for the life of one client, never written anywhere, never read from a browser.
 */
function cookieJar() {
  let cookies: readonly StoredCookie[] = [];
  return {
    header(url: URL): string | undefined {
      const sent = cookies
        .filter(({ of, within }) => (within ? isIn(url.hostname, of) : of === url.host))
        .filter(({ secure }) => !secure || url.protocol === "https:")
        .map(({ name, value }) => `${name}=${value}`);
      return sent.length === 0 ? undefined : sent.join("; ");
    },
    store(url: URL, setCookies: readonly string[]) {
      for (const line of setCookies) {
        const [pair = "", ...attributes] = line.split(";").map((part) => part.trim());
        const equals = pair.indexOf("=");
        if (equals < 1) continue;
        const name = pair.slice(0, equals);
        const attribute = (key: string) =>
          attributes.find((a) => a.toLowerCase().startsWith(`${key}=`))?.slice(key.length + 1);
        const domain = attribute("domain")?.replace(/^\./, "").toLowerCase() ?? "";
        // A host gives no cookie to a domain that is not its own.
        if (domain !== "" && !isIn(url.hostname, domain)) continue;
        const within = domain !== "" && !SHARED.test(domain) && !/^[\d.]+$/.test(domain);
        const of = within ? domain : url.host;
        const maxAge = attribute("max-age");
        const expires = attribute("expires");
        const gone =
          (maxAge !== undefined && Number(maxAge) <= 0) ||
          (maxAge === undefined && expires !== undefined && Date.parse(expires) <= Date.now());
        cookies = cookies.filter(
          (one) => one.name !== name || one.of !== of || one.within !== within,
        );
        if (gone) continue;
        const secure = attributes.some((a) => a.toLowerCase() === "secure");
        cookies = [...cookies, { name, value: pair.slice(equals + 1), secure, of, within }];
      }
    },
  };
}

/**
 * The real client, over `fetch` (the global one unless a test gives its own). It says what it is
 * (`userAgent`) and is never made to look like a browser. Redirects are followed here, at most
 * `MAX_REDIRECTS`, so cookies stay with the site that set them and a request's own headers (a key)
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
