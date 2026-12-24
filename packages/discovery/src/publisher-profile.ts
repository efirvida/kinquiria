/**
 * Publisher profiles — ADR-0070. A profile is data: where one publisher puts the open copy of an article,
 * which hosts make its site, whether the site shows a robot check, and the pace it needs. This file is the
 * engine's pure half (matching, address templates, spacing and time limit); the harness loads and validates
 * the YAML files. A profile never says how to get around a paywall, a login or a check.
 */
import type { HttpClient, HttpResponse } from "./http.js";

export type ProfileOrigin = "shipped" | "user" | "project";

export interface ProfileFullText {
  /** A URL template: `{doi}` and the ids the profile captures, e.g. `{pii}`. */
  readonly url: string;
  readonly expect: "pdf" | "jats";
}

export interface PublisherProfile {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  /** The date a live check confirmed the addresses, or null while none did. */
  readonly verified: string | null;
  readonly doiPrefixes?: readonly string[];
  /** The publisher's site: exact hosts, or `*.domain` for every subdomain of a domain. */
  readonly hosts?: readonly string[];
  /** Ids taken from the landing URL: name to a regular expression whose first group is the id. */
  readonly ids?: Readonly<Record<string, string>>;
  readonly fullText?: readonly ProfileFullText[];
  readonly checks?: boolean;
  readonly minIntervalMs?: number;
  readonly timeoutMs?: number;
}

export interface LoadedProfile extends PublisherProfile {
  readonly origin: ProfileOrigin;
  /** The file it was read from. */
  readonly path?: string;
}

/** What an attempt records of the profile that produced it. */
export interface ProfileTag {
  readonly id: string;
  readonly origin: ProfileOrigin;
  readonly version: number;
}

export const profileTag = (profile: LoadedProfile): ProfileTag => ({
  id: profile.id,
  origin: profile.origin,
  version: profile.version,
});

/** An exact host, or `*.domain` for its subdomains (not the bare domain). Case does not matter. */
export function hostMatches(pattern: string, host: string): boolean {
  const p = pattern.toLowerCase();
  const h = host.toLowerCase();
  return p.startsWith("*.") ? h.endsWith(p.slice(1)) : p === h;
}

export const profileOwnsHost = (
  profile: { readonly hosts?: readonly string[] },
  host: string,
): boolean => (profile.hosts ?? []).some((pattern) => hostMatches(pattern, host));

/** The first profile whose DOI prefix or host matches. Profiles come in precedence order. */
export function matchProfile(
  profiles: readonly LoadedProfile[],
  work: { readonly doi?: string; readonly host?: string },
): LoadedProfile | undefined {
  const doi = work.doi?.trim().toLowerCase();
  return profiles.find(
    (profile) =>
      (doi !== undefined &&
        doi !== "" &&
        (profile.doiPrefixes ?? []).some((prefix) => doi.startsWith(`${prefix.toLowerCase()}/`))) ||
      (work.host !== undefined && work.host !== "" && profileOwnsHost(profile, work.host)),
  );
}

/** The ids a profile captures from a landing URL; one the URL does not carry is absent. */
export function capturedIds(profile: PublisherProfile, landingUrl: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [name, pattern] of Object.entries(profile.ids ?? {})) {
    let value: string | undefined;
    try {
      value = new RegExp(pattern).exec(landingUrl)?.[1];
    } catch {
      value = undefined;
    }
    if (value !== undefined && value !== "") found[name] = value;
  }
  return found;
}

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9]*)\}/g;

/**
 * The profile's full-text addresses for a work, in the profile's order. A template whose placeholder has no
 * value (an id the landing URL did not carry) is skipped: nothing is sent with a hole in it.
 */
export function fullTextAddresses(
  profile: PublisherProfile,
  work: { readonly doi?: string; readonly landingUrl?: string },
): ProfileFullText[] {
  const values: Record<string, string> = {};
  if (work.doi !== undefined && work.doi !== "")
    values.doi = work.doi.split("/").map(encodeURIComponent).join("/");
  if (work.landingUrl !== undefined)
    for (const [name, value] of Object.entries(capturedIds(profile, work.landingUrl)))
      values[name] = encodeURIComponent(value);
  const out: ProfileFullText[] = [];
  for (const template of profile.fullText ?? []) {
    let complete = true;
    const url = template.url.replace(PLACEHOLDER, (_all, name: string) => {
      const value = values[name];
      if (value === undefined) complete = false;
      return value ?? "";
    });
    if (complete) out.push({ url, expect: template.expect });
  }
  return out;
}

/** The page the person is shown to pass a check at once: the first exact host of the profile. */
export function entryUrl(profile: PublisherProfile): string | undefined {
  const host = (profile.hosts ?? []).find((pattern) => !pattern.startsWith("*."));
  return host === undefined ? undefined : `https://${host}/`;
}

interface Clock {
  readonly now: () => number;
  readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
}

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, ms);
      signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(signal.reason);
        },
        { once: true },
      );
    }),
};

/**
 * Spaces the requests one site gets, across every work of a pass: each profile id has one line, and a request
 * leaves it `minIntervalMs` after the previous one left.
 */
export class SitePacer {
  readonly #lines = new Map<string, { last: number | undefined; tail: Promise<unknown> }>();
  constructor(private readonly clock: Clock = realClock) {}

  async wait(id: string, minIntervalMs: number, signal?: AbortSignal): Promise<void> {
    const line = this.#lines.get(id) ?? { last: undefined, tail: Promise.resolve() };
    this.#lines.set(id, line);
    const turn = line.tail.then(async () => {
      signal?.throwIfAborted();
      if (line.last !== undefined) {
        const left = line.last + minIntervalMs - this.clock.now();
        if (left > 0) await this.clock.sleep(left, signal);
      }
      line.last = this.clock.now();
    });
    line.tail = turn.catch(() => undefined);
    await turn;
  }
}

/** The pacer a pass shares, so works running at once to one site do not hit it together. */
export const sharedPacer = new SitePacer();

/**
 * A client whose requests to the profile's hosts keep its spacing (`minIntervalMs`) and time limit
 * (`timeoutMs`); requests to any other host go through as they are.
 */
export function profileHttp(
  base: HttpClient,
  profile: PublisherProfile,
  pacer: SitePacer = sharedPacer,
): HttpClient {
  const prepare = async (
    url: string,
    init: Parameters<HttpClient["get"]>[1],
  ): Promise<Parameters<HttpClient["get"]>[1]> => {
    let host: string;
    try {
      host = new URL(url).host;
    } catch {
      return init;
    }
    if (!profileOwnsHost(profile, host)) return init;
    if (profile.minIntervalMs !== undefined && profile.minIntervalMs > 0)
      await pacer.wait(profile.id, profile.minIntervalMs, init?.signal);
    if (profile.timeoutMs === undefined) return init;
    const limit = AbortSignal.timeout(profile.timeoutMs);
    return {
      ...init,
      signal: init?.signal === undefined ? limit : AbortSignal.any([init.signal, limit]),
    };
  };
  const getBytes = base.getBytes?.bind(base);
  return {
    get: async (url, init): Promise<HttpResponse> => base.get(url, await prepare(url, init)),
    ...(getBytes === undefined
      ? {}
      : {
          getBytes: async (url, init): Promise<HttpResponse> =>
            getBytes(url, await prepare(url, init)),
        }),
  };
}
