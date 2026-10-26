import type { WorkbenchBridge, WorkbenchEvent } from "@gentle-science/workbench-server/protocol";

declare global {
  interface Window {
    /** Present only in Electron, where the preload exposes it. */
    workbench?: WorkbenchBridge;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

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
      throw new Error(`${String(error.code)}: ${String(error.message)}`);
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

export const createTransport = (): WorkbenchBridge => window.workbench ?? createHttpTransport();
