import { isEvent, isResponse, type WorkbenchEvent } from "@kinquiria/workbench-server/protocol";
import type { ProjectBackend } from "./project-lifecycle.js";

interface ProcessPort {
  postMessage(message: unknown): void;
  on(event: "message", listener: (event: { data: unknown }) => void): unknown;
  start(): void;
  close(): void;
}
interface ProcessHost {
  postMessage(message: unknown): void;
  on(event: "message", listener: (message: unknown) => void): unknown;
  on(event: "exit", listener: () => void): unknown;
  kill(): boolean;
}
const closedError = () => ({ code: "server_closed", message: "Project server closed" });

/** The utility's private request port and main-only shutdown/flush handshake. */
export function createProjectProcess(options: {
  server: ProcessHost;
  port: ProcessPort;
  signal: AbortSignal;
  timeoutMs?: number;
}): ProjectBackend & { close(): Promise<void> } {
  const { server, port, signal } = options;
  const timeoutMs = options.timeoutMs ?? 30_000;
  let counter = 0;
  let closing = false;
  let exited = false;
  let closePromise: Promise<void> | undefined;
  let finishClose: ((error?: Error) => void) | undefined;
  const listeners = new Set<(event: WorkbenchEvent) => void>();
  const pending = new Map<
    string,
    {
      resolve(value: unknown): void;
      reject(error: unknown): void;
      timer?: ReturnType<typeof setTimeout>;
    }
  >();
  const refusePending = () => {
    for (const waiting of pending.values()) {
      clearTimeout(waiting.timer);
      waiting.reject(closedError());
    }
    pending.clear();
    listeners.clear();
  };
  function close(): Promise<void> {
    if (closePromise) return closePromise;
    closing = true;
    refusePending();
    signal.removeEventListener("abort", abort);
    closePromise = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          finishClose?.(
            new Error("Project server shutdown timed out; conversation flush is not confirmed"),
          ),
        timeoutMs,
      );
      let finished = false;
      finishClose = (error) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        port.close();
        if (!exited) server.kill(); // Only after acknowledgement or explicit failure cleanup.
        if (error) reject(error);
        else resolve();
      };
      if (exited) {
        finishClose(new Error("Project server exited; conversation flush is not confirmed"));
        return;
      }
      try {
        server.postMessage({ kind: "workbench:shutdown" });
      } catch {
        finishClose(
          new Error("Project server shutdown failed; conversation flush is not confirmed"),
        );
      }
    });
    return closePromise;
  }
  const abort = () => {
    void close().catch(() => {});
  };
  server.on("exit", () => {
    exited = true;
    refusePending();
    finishClose?.(new Error("Project server exited; conversation flush is not confirmed"));
  });
  server.on("message", (message) => {
    if (typeof message !== "object" || message === null) return;
    const reply = message as { kind?: unknown; ok?: unknown };
    if (reply.kind !== "workbench:closed" || !closing) return;
    finishClose?.(
      reply.ok === true
        ? undefined
        : new Error("Project server shutdown failed; conversation flush is not confirmed"),
    );
  });
  port.on("message", ({ data }) => {
    if (closing || exited) return;
    if (isEvent(data)) {
      for (const listener of listeners) listener(data);
      return;
    }
    if (!isResponse(data)) return;
    const waiting = pending.get(data.id);
    if (!waiting) return;
    pending.delete(data.id);
    clearTimeout(waiting.timer);
    if (data.ok) waiting.resolve(data.result);
    else waiting.reject(data.error);
  });
  port.start();
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  return {
    request(method, params) {
      if (closing || exited) return Promise.reject(closedError());
      const id = `main${++counter}`;
      return new Promise((resolve, reject) => {
        // Preserve existing long-running command behavior. Only the readiness probe has a deadline.
        const timer =
          method === "app.info"
            ? setTimeout(() => {
                pending.delete(id);
                reject({
                  code: "server_timeout",
                  message: "Project server did not become ready within the deadline",
                });
              }, timeoutMs)
            : undefined;
        pending.set(id, { resolve, reject, ...(timer ? { timer } : {}) });
        try {
          port.postMessage({ id, method, params });
        } catch (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(error);
        }
      });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close,
  };
}
