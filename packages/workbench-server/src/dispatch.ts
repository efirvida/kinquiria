import { type ErrorData, InvalidParams, MethodError, type Said } from "./errors.js";
import {
  parseRequest,
  validateParams,
  type WorkbenchEvent,
  type WorkbenchResponse,
} from "./protocol.js";

/** What a transport serves: the server of a project, or the one of the application with no project open. */
export interface WorkbenchServer {
  handle(raw: unknown): Promise<WorkbenchResponse>;
  subscribe(listener: (event: WorkbenchEvent) => void): () => void;
  close(): Promise<void>;
}

type Handler = (params: never) => unknown;

const fail = (
  id: string,
  code: string,
  message: string,
  data?: ErrorData,
  said?: Said,
): WorkbenchResponse => ({
  id,
  ok: false,
  error: {
    code,
    message,
    ...(data === undefined ? {} : { data }),
    ...(said === undefined ? {} : { said }),
  },
});

/** Answers requests from a table of methods: checks the request and its params, and turns a refusal into its code. */
export function createDispatcher(options: {
  readonly table: object;
  readonly closed: () => boolean;
  /** Lets the server say what the params mean before the method sees them; default: as they came. */
  readonly read?: (params: Record<string, unknown>) => Record<string, unknown>;
  /** What to say of a method that is not in the table; default: that it is unknown. */
  readonly missing?: (method: string) => { code: string; message: string } | undefined;
}): WorkbenchServer["handle"] {
  const handlers = options.table as Record<string, Handler>;
  return async (raw) => {
    const parsed = parseRequest(raw);
    if (!parsed.ok) return fail(parsed.id, "invalid_request", parsed.message);
    const { id, method, params } = parsed.request;
    if (options.closed()) return fail(id, "closed", "server is closed");
    const handler = Object.hasOwn(handlers, method) ? handlers[method] : undefined;
    if (!handler) {
      const refusal = options.missing?.(method);
      return fail(
        id,
        refusal?.code ?? "unknown_method",
        refusal?.message ?? `unknown method: ${method}`,
      );
    }
    try {
      const problems = validateParams(method, params);
      if (problems.length > 0) throw new InvalidParams(problems.join("; "));
      return {
        id,
        ok: true,
        result: await handler(
          (options.read?.(params as Record<string, unknown>) ?? params) as never,
        ),
      };
    } catch (error) {
      if (error instanceof InvalidParams) return fail(id, "invalid_params", error.message);
      if (error instanceof MethodError)
        return fail(id, error.code, error.message, error.data, error.said);
      // Never echo the thrown message or stack: it can carry paths and secrets.
      return fail(id, "internal", "internal error");
    }
  };
}

/** The listeners of a server: one that throws never stops the others. */
export function createListeners() {
  const listeners = new Set<(event: WorkbenchEvent) => void>();
  return {
    emit(event: WorkbenchEvent): void {
      for (const listener of [...listeners]) {
        try {
          listener(event);
        } catch {
          // One broken subscriber must not stop the others or fail the request.
        }
      }
    },
    subscribe(listener: (event: WorkbenchEvent) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear: () => listeners.clear(),
  };
}
