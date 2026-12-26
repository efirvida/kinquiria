/**
 * A robot check is the person's to pass — ADR-0028 decision 4. When a site shows one, every work
 * on that site waits, not only the one that met it; works on other sites go on. One check window
 * is shown at a time for the whole pass: sites queue, and each site is shown once, however many
 * of its works wait. Once the person passed it, that site is reached through the browser session
 * they passed it in; if they skipped it, its works end as blocked, for them to open later.
 */
import { appendFileSync } from "node:fs";
import {
  type HttpClient,
  type HttpResponse,
  profileOwnsHost,
  readLandingPage,
  SiteBlockedError,
} from "@kinquiria/discovery";
import { envSetting } from "./env.js";

/** The workbench's browser: its own lasting session, and a visible window for a check. */
export interface BrowserSession {
  /** Requests through the browser's session: its cookies and its own user agent. */
  readonly http: HttpClient;
  /**
   * The same session, asked for a site the person has passed: the page it answers may be the
   * interstitial that follows a pass, which is given a short time to clear. Absent: `http`.
   */
  readonly afterPass?: HttpClient;
  /**
   * Show the page in a visible window for the person. Resolves "passed" when the page no longer
   * shows a check, "skipped" when they close the window; aborting closes it.
   */
  challenge(url: string, signal: AbortSignal): Promise<"passed" | "skipped">;
}

/** The part of a publisher profile the gate needs: which hosts make its site (ADR-0070). */
export interface SiteProfile {
  readonly id: string;
  readonly hosts?: readonly string[];
}

/** What a work does while it waits: its time limit stops counting. */
export interface WaitHooks {
  pause(): void;
  resume(): void;
}

export interface GateState {
  /** The site whose window is open now, if any. */
  readonly showing?: { readonly host: string; readonly url: string; readonly waiting: number };
  /** Sites waiting for their turn after it. */
  readonly queued: number;
}

type Status = "waiting" | "passed" | "skipped";

interface Site {
  status: Status;
  readonly url: string;
  readonly done: Promise<Status>;
  readonly abort: AbortController;
  shown: boolean;
  waiting: number;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return url;
  }
};

/** A trace of the gate's decisions, for diagnosing a live run: set KINQUIRIA_TRACE_FULLTEXTS to a file. */
function trace(what: string, data: Record<string, unknown>): void {
  const file = envSetting("TRACE_FULLTEXTS");
  if (!file) return;
  appendFileSync(
    file,
    `${JSON.stringify({ at: new Date().toISOString(), side: "gate", what, ...data })}\n`,
  );
}

/**
 * One check window at a time in the whole process, whatever pass asked for it: two passes, or two
 * libraries, never stack windows on top of each other.
 */
let windows: Promise<unknown> = Promise.resolve();

export class SiteGate {
  readonly #sites = new Map<string, Site>();
  /**
   * Addresses a passed site pointed to as an article's full text, or redirected to: exact URL to
   * the host of the passed site that gave it. Never a host, never a registrable domain.
   */
  readonly #granted = new Map<string, string>();

  constructor(
    private readonly browser: BrowserSession,
    private readonly onChange: (state: GateState) => void = () => undefined,
    /** A profile's hosts are one site: a check passed on one host serves all of them (ADR-0070 decision 3). */
    private readonly profiles: readonly SiteProfile[] = [],
  ) {}

  /** The site a host belongs to: its profile's, or the host itself. */
  #key(host: string): string {
    const profile = this.profiles.find((candidate) => profileOwnsHost(candidate, host));
    return profile === undefined ? host : `profile:${profile.id}`;
  }

  state(): GateState {
    const sites = [...this.#sites.entries()].filter(([, site]) => site.status === "waiting");
    const showing = sites.find(([, site]) => site.shown);
    return {
      ...(showing
        ? {
            showing: {
              host: hostOf(showing[1].url),
              url: showing[1].url,
              waiting: showing[1].waiting,
            },
          }
        : {}),
      queued: sites.filter(([, site]) => !site.shown).length,
    };
  }

  #changed() {
    this.onChange(this.state());
  }

  /** A page of `url` shows a check: queue its site's window, or join the wait already queued. */
  #queue(url: string): Site {
    const host = hostOf(url);
    const key = this.#key(host);
    const known = this.#sites.get(key);
    if (known !== undefined) {
      trace("joins", { host, url, status: known.status });
      return known;
    }
    trace("queue", { host, url });
    const abort = new AbortController();
    let site!: Site;
    // The browser's session may already pass: its cookies last from an earlier check. Ask it
    // quietly first, and show a window only when it too meets the check.
    const quietly = async (): Promise<boolean> => {
      try {
        const answer = await this.browser.http.get(url, { signal: abort.signal });
        const passes =
          answer.status < 400 &&
          readLandingPage(answer.body, answer.url ?? url).blocked === undefined;
        trace("quiet try", {
          host,
          url,
          status: answer.status,
          passes,
          title: /<title>([^<]{0,60})/i.exec(answer.body)?.[1],
        });
        return passes;
      } catch (error) {
        trace("quiet try failed", { host, url, error: String(error).slice(0, 200) });
        return false;
      }
    };
    const done = quietly().then((passes): Status | Promise<Status> => {
      if (passes) return "passed";
      const turn = windows.then(async (): Promise<Status> => {
        if (abort.signal.aborted) return "skipped";
        site.shown = true;
        this.#changed();
        try {
          const result = await this.browser.challenge(url, abort.signal);
          trace("window", { host, url, result });
          return result;
        } catch (error) {
          trace("window failed", { host, url, error: String(error).slice(0, 200) });
          return "skipped";
        }
      });
      windows = turn.catch(() => undefined);
      return turn;
    });
    site = { status: "waiting", url, done, abort, shown: false, waiting: 0 };
    void done.then(
      (status) => {
        site.status = status;
        this.#changed();
      },
      () => undefined,
    );
    this.#sites.set(key, site);
    this.#changed();
    return site;
  }

  /** Wait for a site's check, counting the work as waiting and pausing its time limit. */
  async #wait(site: Site, hooks: WaitHooks | undefined): Promise<Status> {
    if (site.status !== "waiting") return site.status;
    site.waiting++;
    this.#changed();
    hooks?.pause();
    try {
      const status = await site.done;
      return status;
    } finally {
      hooks?.resume();
      site.waiting--;
      this.#changed();
    }
  }

  /** A work met a check on `url`. True once the person passed it; false if they skipped the site. */
  async blocked(url: string, hooks?: WaitHooks): Promise<boolean> {
    const status = await this.#wait(this.#queue(url), hooks);
    trace("blocked answered", { url, status });
    return status === "passed";
  }

  /**
   * A page the passed site `origin` answered: the full-text addresses it links to, and the address
   * it redirected to, are that site's to reach through the same session.
   */
  #learn(origin: string, url: string, answer: HttpResponse): void {
    const grant = (target: string) => {
      if (this.#granted.has(target)) return;
      this.#granted.set(target, origin);
      trace("grant", { origin, from: url, url: target });
    };
    const at = answer.url ?? url;
    if (at !== url) grant(at);
    if (answer.status >= 400 || answer.body === "") return;
    const page = readLandingPage(answer.body, at);
    for (const target of [...page.pdf, ...page.xml]) grant(target);
    // An HTML answer that only sends the reader on (meta refresh, script) names where, as a redirect does.
    if (page.redirect !== undefined) grant(page.redirect);
  }

  /** The person skips a site: its window closes and its works end as blocked. */
  skip(host: string): void {
    const site = this.#sites.get(this.#key(host.toLowerCase()));
    if (site === undefined || site.status !== "waiting") return;
    site.abort.abort();
  }

  /** Close every window and let every waiting work end; for a cancelled pass. */
  close(): void {
    for (const site of this.#sites.values()) site.abort.abort();
  }

  /**
   * A work's client: a request to a site waiting for its check waits too; a site the person
   * passed is reached through the browser's session; a site they skipped is refused as blocked.
   */
  client(base: HttpClient, hooks?: WaitHooks): HttpClient {
    const route = async (
      url: string,
      call: (client: HttpClient) => Promise<HttpResponse>,
    ): Promise<HttpResponse> => {
      const host = hostOf(url);
      const key = this.#key(host);
      const site = this.#sites.get(key);
      const status = site === undefined ? undefined : await this.#wait(site, hooks);
      if (status === "skipped")
        throw new SiteBlockedError(`${host} asks for a robot check, which was skipped`);
      // An address a passed site gave is reached with that site's session, whatever its host.
      const origin = status === undefined ? this.#granted.get(url) : undefined;
      const viaGrant = origin !== undefined && this.#sites.get(origin)?.status === "passed";
      if (viaGrant) trace("granted request", { host, url, origin });
      const viaSession = status === "passed" || viaGrant;
      const answer = await call(viaSession ? (this.browser.afterPass ?? this.browser.http) : base);
      if (status === "passed") this.#learn(key, url, answer);
      else if (viaGrant) this.#learn(origin, url, answer);
      return answer;
    };
    return {
      get: (url, init) => route(url, (client) => client.get(url, init)),
      getBytes: (url, init) =>
        route(url, (client) => {
          if (client.getBytes === undefined)
            throw new Error("the client cannot fetch binary content");
          return client.getBytes(url, init);
        }),
    };
  }
}

/** A time limit that stops counting while its work waits for the person. */
export function pausableLimit(
  ms: number,
  outer?: AbortSignal,
): WaitHooks & { readonly signal: AbortSignal; stop(): void } {
  const controller = new AbortController();
  let left = ms;
  let started = Date.now();
  const arm = (after: number) => {
    const handle = setTimeout(() => controller.abort(), after);
    // A finished work's limit must not keep the process alive.
    handle.unref?.();
    return handle;
  };
  let timer: ReturnType<typeof setTimeout> | undefined = arm(left);
  let paused = 0;
  outer?.addEventListener("abort", () => controller.abort(outer.reason), { once: true });
  return {
    signal: controller.signal,
    pause() {
      if (paused++ > 0 || timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      left -= Date.now() - started;
    },
    resume() {
      if (--paused > 0 || controller.signal.aborted) return;
      started = Date.now();
      timer = arm(Math.max(0, left));
    },
    stop() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
  };
}
