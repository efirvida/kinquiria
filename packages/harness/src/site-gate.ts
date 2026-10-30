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
  readLandingPage,
  SiteBlockedError,
} from "@kinquiria/discovery";

/** The workbench's browser: its own lasting session, and a visible window for a check. */
export interface BrowserSession {
  /** Requests through the browser's session: its cookies and its own user agent. */
  readonly http: HttpClient;
  /**
   * Show the page in a visible window for the person. Resolves "passed" when the page no longer
   * shows a check, "skipped" when they close the window; aborting closes it.
   */
  challenge(url: string, signal: AbortSignal): Promise<"passed" | "skipped">;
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

/** A trace of the gate's decisions, for diagnosing a live run: set GS_TRACE_FULLTEXTS to a file. */
function trace(what: string, data: Record<string, unknown>): void {
  const file = process.env.GS_TRACE_FULLTEXTS;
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

  constructor(
    private readonly browser: BrowserSession,
    private readonly onChange: (state: GateState) => void = () => undefined,
  ) {}

  state(): GateState {
    const sites = [...this.#sites.entries()].filter(([, site]) => site.status === "waiting");
    const showing = sites.find(([, site]) => site.shown);
    return {
      ...(showing
        ? { showing: { host: showing[0], url: showing[1].url, waiting: showing[1].waiting } }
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
    const known = this.#sites.get(host);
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
    this.#sites.set(host, site);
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

  /** The person skips a site: its window closes and its works end as blocked. */
  skip(host: string): void {
    const site = this.#sites.get(host.toLowerCase());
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
      const site = this.#sites.get(hostOf(url));
      const status = site === undefined ? undefined : await this.#wait(site, hooks);
      if (status === "skipped")
        throw new SiteBlockedError(`${hostOf(url)} asks for a robot check, which was skipped`);
      return call(status === "passed" ? this.browser.http : base);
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
