/**
 * The workbench's browser, reached from the server over a port (ADR-0028 decision 4). Electron's
 * main process owns the browser: a lasting session of its own, requests through that session
 * (its cookies and its own user agent), and a visible window in which the person passes a robot
 * check. The server asks over this port; main answers. Both sides import this module.
 */
import { readLandingPage } from "@kinquiria/discovery";
import type { BrowserSession } from "@kinquiria/harness";

/** One side of a port: Electron's MessagePortMain and Node's MessagePort are adapted to it. */
export interface PortSide {
  postMessage(message: unknown): void;
  onMessage(callback: (message: unknown) => void): void;
}

type Request =
  | {
      readonly id: number;
      readonly op: "fetch";
      readonly url: string;
      readonly binary: boolean;
      readonly headers?: Readonly<Record<string, string>>;
      /** The person has passed this site: the page may be the interstitial that follows. */
      readonly afterPass?: boolean;
    }
  | { readonly id: number; readonly op: "challenge"; readonly url: string }
  | { readonly id: number; readonly op: "abort"; readonly target: number };

type Reply =
  | {
      readonly id: number;
      readonly ok: true;
      readonly status?: number;
      readonly url?: string;
      readonly headers?: Record<string, string>;
      readonly body?: string;
      readonly bytes?: Uint8Array;
      readonly result?: "passed" | "skipped";
    }
  | { readonly id: number; readonly ok: false; readonly error: string };

/** Whether a page still shows a robot check, by the same reader the downloader uses. */
export const showsCheck = (html: string, url: string): boolean =>
  readLandingPage(html, url).blocked !== undefined;

/** A page as it was looked at: its html and the address it was at. */
export interface Look {
  readonly html: string;
  readonly url: string;
}

/**
 * The rule for "the check is gone": two looks in a row that show none, not a flash between pages.
 * One counter for the visible window and for the hidden page.
 */
export class ClearLooks {
  #clear = 0;
  constructor(private readonly needed = 2) {}
  /** Record a look; true once enough consecutive looks showed no check. */
  see(look: Look | undefined): boolean {
    this.#clear = look !== undefined && !showsCheck(look.html, look.url) ? this.#clear + 1 : 0;
    return this.#clear >= this.needed;
  }
}

/**
 * Look at a page every `everyMs` until it no longer shows a check (two looks in a row), within
 * `timeoutMs`. It only reads: it never touches the page. If the check stays, the last page seen
 * comes back as it is, with `clear: false`, for the person to pass; nothing is solved or waited
 * out beyond the time limit. `undefined` when no look ever read a page.
 */
export async function readWhenClear(
  look: () => Promise<Look | undefined>,
  options: { everyMs: number; timeoutMs: number; signal?: AbortSignal },
): Promise<{ page: Look; clear: boolean } | undefined> {
  const rule = new ClearLooks();
  const until = Date.now() + options.timeoutMs;
  let last: Look | undefined;
  for (;;) {
    const seen = await look().catch(() => undefined);
    if (seen !== undefined) last = seen;
    if (rule.see(seen) && last !== undefined) return { page: last, clear: true };
    if (options.signal?.aborted || Date.now() + options.everyMs >= until)
      return last === undefined ? undefined : { page: last, clear: false };
    await new Promise((resolve) => setTimeout(resolve, options.everyMs));
  }
}

/** How long the interstitial after the person's pass may take to clear. */
export const AFTER_PASS_MS = 10_000;

/**
 * Read a hidden page. Only after the person's pass is it given time to clear (two clear looks,
 * at most `AFTER_PASS_MS`); any other page is read once, as it is, and a check stays a check:
 * waiting out a check is never done (ADR-0028 decision 4).
 */
export async function readPage(
  look: () => Promise<Look | undefined>,
  options: {
    afterPass: boolean;
    everyMs?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
  },
): Promise<{ page: Look; clear: boolean } | undefined> {
  if (options.afterPass)
    return readWhenClear(look, {
      everyMs: options.everyMs ?? 500,
      timeoutMs: options.timeoutMs ?? AFTER_PASS_MS,
      ...(options.signal ? { signal: options.signal } : {}),
    });
  const page = await look();
  return page === undefined ? undefined : { page, clear: !showsCheck(page.html, page.url) };
}

/**
 * The server's side: a BrowserSession whose requests go over a port attached later (the port
 * arrives after the server is made). Until then, requests wait.
 */
export function browserOverPort(): {
  readonly session: BrowserSession;
  attach(port: PortSide): void;
} {
  let port: PortSide | undefined;
  const queued: Request[] = [];
  const pending = new Map<number, { resolve(reply: Reply): void }>();
  let counter = 0;
  const send = (request: Request) => (port ? port.postMessage(request) : queued.push(request));
  type Ask =
    | {
        readonly op: "fetch";
        readonly url: string;
        readonly binary: boolean;
        readonly headers?: Readonly<Record<string, string>>;
        readonly afterPass: boolean;
      }
    | { readonly op: "challenge"; readonly url: string };
  const ask = (request: Ask, signal?: AbortSignal) =>
    new Promise<Reply>((resolve, reject) => {
      const id = ++counter;
      pending.set(id, { resolve });
      send({ ...request, id } as Request);
      signal?.addEventListener(
        "abort",
        () => {
          send({ id: ++counter, op: "abort", target: id });
          if (request.op === "fetch") {
            pending.delete(id);
            reject(signal.reason ?? new Error("aborted"));
          }
        },
        { once: true },
      );
    });
  const fetchOver = async (
    url: string,
    binary: boolean,
    afterPass: boolean,
    init?: { readonly headers?: Readonly<Record<string, string>>; readonly signal?: AbortSignal },
  ) => {
    const reply = await ask(
      { op: "fetch", url, binary, afterPass, ...(init?.headers ? { headers: init.headers } : {}) },
      init?.signal,
    );
    if (!reply.ok) throw new Error(reply.error);
    return {
      status: reply.status ?? 0,
      headers: reply.headers ?? {},
      body: reply.body ?? "",
      ...(reply.bytes ? { bytes: reply.bytes } : {}),
      ...(reply.url ? { url: reply.url } : {}),
    };
  };
  return {
    session: {
      http: {
        get: (url, init) => fetchOver(url, false, false, init),
        getBytes: (url, init) => fetchOver(url, true, false, init),
      },
      afterPass: {
        get: (url, init) => fetchOver(url, false, true, init),
        getBytes: (url, init) => fetchOver(url, true, true, init),
      },
      async challenge(url, signal) {
        const reply = await ask({ op: "challenge", url }, signal);
        return reply.ok ? (reply.result ?? "skipped") : "skipped";
      },
    },
    attach(side) {
      port = side;
      side.onMessage((message) => {
        const reply = message as Reply;
        const waiter = pending.get(reply.id);
        if (waiter === undefined) return;
        pending.delete(reply.id);
        waiter.resolve(reply);
      });
      for (const request of queued.splice(0)) side.postMessage(request);
    },
  };
}

/** Main's side: what it does with its own session and windows. */
export interface BrowserHost {
  fetch(
    url: string,
    binary: boolean,
    headers: Readonly<Record<string, string>> | undefined,
    signal: AbortSignal,
    /** The gate says the person passed this site; only then may a page be given time to clear. */
    afterPass?: boolean,
  ): Promise<{
    status: number;
    url: string;
    headers: Record<string, string>;
    body?: string;
    bytes?: Uint8Array;
  }>;
  challenge(url: string, signal: AbortSignal): Promise<"passed" | "skipped">;
}

/** Answer the server's requests with main's browser. */
export function serveBrowser(port: PortSide, host: BrowserHost): void {
  const running = new Map<number, AbortController>();
  port.onMessage((message) => {
    const request = message as Request;
    if (request.op === "abort") {
      running.get(request.target)?.abort();
      return;
    }
    const controller = new AbortController();
    running.set(request.id, controller);
    const work =
      request.op === "fetch"
        ? host
            .fetch(
              request.url,
              request.binary,
              request.headers,
              controller.signal,
              request.afterPass === true,
            )
            .then((answer) => ({ id: request.id, ok: true as const, ...answer }))
        : host
            .challenge(request.url, controller.signal)
            .then((result) => ({ id: request.id, ok: true as const, result }));
    void work
      .catch((error: unknown) => ({
        id: request.id,
        ok: false as const,
        error: error instanceof Error ? error.message : String(error),
      }))
      .then((reply) => {
        running.delete(request.id);
        port.postMessage(reply);
      });
  });
}
