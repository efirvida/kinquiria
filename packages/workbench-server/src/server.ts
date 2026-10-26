import { basename } from "node:path";
import {
  type AppInfo,
  PROTOCOL_VERSION,
  parseRequest,
  type WorkbenchEvent,
  type WorkbenchResponse,
} from "./protocol.js";

export interface WorkbenchServerOptions {
  projectDir: string;
  now?: () => Date;
}

export interface WorkbenchServer {
  handle(raw: unknown): Promise<WorkbenchResponse>;
  subscribe(listener: (event: WorkbenchEvent) => void): () => void;
  close(): Promise<void>;
}

class InvalidParams extends Error {}

const fail = (id: string, code: string, message: string): WorkbenchResponse => ({
  id,
  ok: false,
  error: { code, message },
});

const requireEmpty = (params: unknown): void => {
  if (typeof params !== "object" || params === null || Array.isArray(params)) {
    throw new InvalidParams("params must be an object");
  }
  if (Object.keys(params).length > 0) throw new InvalidParams("params must be empty");
};

export function createWorkbenchServer(options: WorkbenchServerOptions): WorkbenchServer {
  const now = options.now ?? (() => new Date());
  const listeners = new Set<(event: WorkbenchEvent) => void>();
  let closed = false;

  const emit = (event: WorkbenchEvent): void => {
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch {
        // One broken subscriber must not stop the others or fail the request.
      }
    }
  };

  const handlers: Record<string, (params: unknown) => unknown> = {
    "app.info": (params): AppInfo => {
      requireEmpty(params);
      return {
        protocol: PROTOCOL_VERSION,
        projectName: basename(options.projectDir),
        serverPid: process.pid,
      };
    },
    "app.ping": (params) => {
      requireEmpty(params);
      emit({ event: "app.pinged", data: { at: now().toISOString() } });
      return { pong: true };
    },
  };

  return {
    async handle(raw) {
      const parsed = parseRequest(raw);
      if (!parsed.ok) return fail(parsed.id, "invalid_request", parsed.message);
      const { id, method, params } = parsed.request;
      if (closed) return fail(id, "closed", "server is closed");
      const handler = Object.hasOwn(handlers, method) ? handlers[method] : undefined;
      if (!handler) return fail(id, "unknown_method", `unknown method: ${method}`);
      try {
        return { id, ok: true, result: await handler(params) };
      } catch (error) {
        if (error instanceof InvalidParams) return fail(id, "invalid_params", error.message);
        // Never echo the thrown message or stack: it can carry paths and secrets.
        return fail(id, "internal", "internal error");
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async close() {
      closed = true;
      listeners.clear();
    },
  };
}
