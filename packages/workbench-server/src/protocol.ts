/**
 * The workbench message layer. One typed method map, three message shapes, and
 * hand-written validators for what crosses a process boundary. The renderer
 * imports types from here and nothing else.
 */
export const PROTOCOL_VERSION = 1;

export interface AppInfo {
  protocol: typeof PROTOCOL_VERSION;
  projectName: string;
  serverPid: number;
}

/** Method name -> its params and result. Add a method here and nowhere else first. */
export interface Methods {
  "app.info": { params: Record<string, never>; result: AppInfo };
  "app.ping": { params: Record<string, never>; result: { pong: true } };
}
export type MethodName = keyof Methods;

export interface WorkbenchRequest<M extends string = string, P = unknown> {
  id: string;
  method: M;
  params: P;
}

export interface WorkbenchError {
  code: string;
  message: string;
}

export type WorkbenchResponse<R = unknown> =
  | { id: string; ok: true; result: R }
  | { id: string; ok: false; error: WorkbenchError };

export interface WorkbenchEvent {
  event: string;
  data: unknown;
}

/** What `window.workbench` and the HTTP client both implement. */
export interface WorkbenchBridge {
  request<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Methods[M]["result"]>;
  subscribe(listener: (event: WorkbenchEvent) => void): () => void;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export type ParsedRequest =
  | { ok: true; request: WorkbenchRequest }
  | { ok: false; id: string; message: string };

/** Validate the envelope only; each method validates its own params. */
export function parseRequest(value: unknown): ParsedRequest {
  if (!isRecord(value)) return { ok: false, id: "", message: "request must be an object" };
  const id = typeof value.id === "string" && value.id !== "" ? value.id : "";
  if (id === "") return { ok: false, id: "", message: "id must be a non-empty string" };
  if (typeof value.method !== "string" || value.method === "") {
    return { ok: false, id, message: "method must be a non-empty string" };
  }
  return {
    ok: true,
    request: { id, method: value.method, params: "params" in value ? value.params : {} },
  };
}

export function isResponse(value: unknown): value is WorkbenchResponse {
  if (!isRecord(value) || typeof value.id !== "string") return false;
  if (value.ok === true) return "result" in value;
  if (value.ok !== false) return false;
  return (
    isRecord(value.error) &&
    typeof value.error.code === "string" &&
    typeof value.error.message === "string"
  );
}

export function isEvent(value: unknown): value is WorkbenchEvent {
  return (
    isRecord(value) && typeof value.event === "string" && value.event !== "" && !("ok" in value)
  );
}
