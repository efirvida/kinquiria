/**
 * The workbench's browser, reached from the server over a port (ADR-0028 decision 4). Electron's
 * main process owns the browser: a lasting session of its own, requests through that session
 * (its cookies and its own user agent), and a visible window in which the person passes a robot
 * check. The server asks over this port; main answers. Both sides import this module.
 */
import { readLandingPage } from "@gentle-science/discovery";
import type { BrowserSession } from "@gentle-science/harness";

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
    init?: { readonly headers?: Readonly<Record<string, string>>; readonly signal?: AbortSignal },
  ) => {
    const reply = await ask(
      { op: "fetch", url, binary, ...(init?.headers ? { headers: init.headers } : {}) },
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
        get: (url, init) => fetchOver(url, false, init),
        getBytes: (url, init) => fetchOver(url, true, init),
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
            .fetch(request.url, request.binary, request.headers, controller.signal)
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
