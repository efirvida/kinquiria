import type { WorkbenchBridge, WorkbenchEvent } from "@kinquiria/workbench-server/protocol";

declare global {
  interface Window {
    /** Present only in Electron, where the preload exposes it. */
    workbench?: WorkbenchBridge;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** A sentence of the server: its text with `{names}`, and the values that go there. */
export interface Said {
  readonly text: string;
  readonly values: Readonly<Record<string, string | number>>;
}

/**
 * What the server refused with. `message` keeps the `code: text` form the views strip; `code` and
 * `data` are what a client acts on: a conflict carries the file's current revision in `data`, a refused deletion
 * of a note what still uses it, a keyword that exists the one there is.
 */
export class WorkbenchRequestError extends Error {
  readonly code: string;
  readonly data: Readonly<Record<string, unknown>> | undefined;
  /** The sentence with `{names}` and their values, when the server sent them (ADR-0076 decision 5). */
  readonly said: Said | undefined;
  constructor(
    code: string,
    message: string,
    data?: Readonly<Record<string, unknown>>,
    said?: Said,
  ) {
    super(`${code}: ${message}`);
    this.name = "WorkbenchRequestError";
    this.code = code;
    this.data = data;
    this.said = said;
  }
}

/** The sentence of a refusal as it came, or nothing when it is not one. */
function saidOf(value: unknown): Said | undefined {
  if (!isRecord(value) || typeof value.text !== "string") return undefined;
  const values = isRecord(value.values)
    ? Object.fromEntries(
        Object.entries(value.values).filter(
          (entry): entry is [string, string | number] =>
            typeof entry[1] === "string" || typeof entry[1] === "number",
        ),
      )
    : {};
  return { text: value.text, values };
}

/** Rebuild the server's error from the wire. Its `data` is kept as it came: the protocol has checked its shape. */
export function requestError(error: Record<string, unknown>): WorkbenchRequestError {
  const data = error.data;
  return new WorkbenchRequestError(
    String(error.code),
    String(error.message),
    isRecord(data) ? data : undefined,
    saidOf(error.said),
  );
}

const TOKEN_KEY = "workbench.token";

/** The token comes in the URL hash, which is never sent; the tab keeps it so that routes can replace the hash. */
function tokenFrom(hash: string): string | null {
  const given = new URLSearchParams(hash.replace(/^#/, "")).get("token");
  if (given) sessionStorage.setItem(TOKEN_KEY, given);
  return given ?? sessionStorage.getItem(TOKEN_KEY);
}

/** Browser mode: POST /rpc plus Server-Sent Events. */
export function createHttpTransport(hash: string = location.hash): WorkbenchBridge {
  const token = tokenFrom(hash);
  const listeners = new Set<(event: WorkbenchEvent) => void>();
  let source: EventSource | undefined;
  let counter = 0;

  return {
    async request(method, params) {
      if (!token) throw new Error("no token in the URL (expected #token=…)");
      const response = await fetch("/rpc", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ id: `h${++counter}`, method, params }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const message: unknown = await response.json();
      if (!isRecord(message) || typeof message.ok !== "boolean")
        throw new Error("malformed response");
      if (message.ok) return message.result as never;
      const error = isRecord(message.error) ? message.error : {};
      throw requestError(error);
    },
    subscribe(listener) {
      listeners.add(listener);
      if (!source && token) {
        source = new EventSource(`/events?token=${encodeURIComponent(token)}`);
        source.onmessage = (message: MessageEvent<string>) => {
          const event: unknown = JSON.parse(message.data);
          if (isRecord(event) && typeof event.event === "string") {
            for (const each of [...listeners]) each(event as unknown as WorkbenchEvent);
          }
        };
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          source?.close();
          source = undefined;
        }
      };
    },
  };
}

/**
 * Electron's preload rejects with a plain `{ code, message, data }` (the context bridge would strip
 * those from an `Error`); give it the same typed error the browser transport throws. The wrapper
 * lives here, so `window.workbench` stays exactly `request` and `subscribe`.
 */
export function withTypedRefusals(bridge: WorkbenchBridge): WorkbenchBridge {
  return {
    request: (method, params) =>
      bridge.request(method, params).catch((failure: unknown) => {
        throw isRecord(failure) && typeof failure.code === "string" && !(failure instanceof Error)
          ? requestError(failure)
          : failure;
      }),
    subscribe: (listener) => bridge.subscribe(listener),
  };
}

export const createTransport = (): WorkbenchBridge =>
  window.workbench ? withTypedRefusals(window.workbench) : createHttpTransport();
