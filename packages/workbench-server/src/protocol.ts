/**
 * The workbench message layer. One typed method map, three message shapes, and
 * hand-written validators for what crosses a process boundary. The renderer
 * imports types from here and nothing else.
 */

import { isPlainObject } from "@kinquiria/core/guards";
import type { NoteUse } from "./errors.js";
import type { ExistingKeyword } from "./keyword-provenance-methods.js";
import { PROJECT_METHODS } from "./methods/project.js";
import { BRIDGE_EVENTS as EVENTS, BRIDGE_METHODS as METHODS, type Methods } from "./methods.js";
import { validate } from "./schema.js";

export { secondsOf } from "./batch-time.js";
export {
  CODE_LICENCES,
  CREDIT_ROLES,
  DATA_LICENCES,
  DEPOSIT_WAYS,
  isOrcid,
} from "./deposit-methods.js";
export {
  type AppInfo,
  type CitationCountsTask,
  type DoiLookupTask,
  type EnrichmentTask,
  type EventName,
  type Events,
  FOLDER_IMPORT_STATUSES,
  type FolderImportTask,
  type FullTextsTask,
  type Methods,
  PROTOCOL_VERSION,
  type RetractionTask,
  TASK_STATES,
  type Task,
} from "./methods.js";
export type MethodName = keyof Methods;
export type HostProjectMethod = keyof typeof PROJECT_METHODS;

/** Only these methods belong to desktop main; future project RPCs stay server-owned. */
export function isHostProjectMethod(method: string): method is HostProjectMethod {
  return Object.hasOwn(PROJECT_METHODS, method);
}

export interface WorkbenchRequest<M extends string = string, P = unknown> {
  id: string;
  method: M;
  params: P;
}

export interface WorkbenchError {
  code: string;
  message: string;
  /** Present only on the errors that document it: `conflict` carries the current `revision`, `duplicate_keyword` the `existing` keyword. */
  data?: { revision: string } | { existing: ExistingKeyword } | { uses: readonly NoteUse[] };
  /**
   * The sentence of `message` with `{names}` where its values go, and the values: an interface writes it in the
   * person's language (ADR-0076 decision 5). Absent on a refusal that has no sentence to translate yet.
   */
  said?: { text: string; values?: Readonly<Record<string, string | number>> };
}

export type WorkbenchResponse<R = unknown> =
  { id: string; ok: true; result: R } | { id: string; ok: false; error: WorkbenchError };

export interface WorkbenchEvent {
  event: string;
  data: unknown;
}

const own = <T extends object>(table: T, key: string): key is Extract<keyof T, string> =>
  Object.hasOwn(table, key);

/** Problems with a request's params for `method`, empty when valid. Unknown fields are problems. */
export function validateParams(method: string, params: unknown): string[] {
  return own(METHODS, method)
    ? validate(METHODS[method].params, params, "params")
    : [`unknown method: ${method}`];
}

/** Problems with a response `result` for `method`, empty when it honours the contract. */
export function validateResult(method: string, result: unknown): string[] {
  return own(METHODS, method)
    ? validate(METHODS[method].result, result, "result")
    : [`unknown method: ${method}`];
}

/** Problems with an emitted event: its name must be declared and its data must fit. */
export function validateEvent(event: WorkbenchEvent): string[] {
  return own(EVENTS, event.event)
    ? validate(EVENTS[event.event], event.data, "data")
    : [`unknown event: ${event.event}`];
}

/** What `window.workbench` and the HTTP client both implement. */
export interface WorkbenchBridge {
  request<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Methods[M]["result"]>;
  subscribe(listener: (event: WorkbenchEvent) => void): () => void;
}

export type ParsedRequest =
  { ok: true; request: WorkbenchRequest } | { ok: false; id: string; message: string };

/** Validate the envelope only; each method validates its own params. */
export function parseRequest(value: unknown): ParsedRequest {
  if (!isPlainObject(value)) return { ok: false, id: "", message: "request must be an object" };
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
  if (!isPlainObject(value) || typeof value.id !== "string") return false;
  if (value.ok === true) return "result" in value;
  if (value.ok !== false) return false;
  return (
    isPlainObject(value.error) &&
    typeof value.error.code === "string" &&
    typeof value.error.message === "string" &&
    (value.error.data === undefined ||
      (isPlainObject(value.error.data) &&
        (typeof value.error.data.revision === "string" ||
          isPlainObject(value.error.data.existing) ||
          Array.isArray(value.error.data.uses)))) &&
    (value.error.said === undefined ||
      (isPlainObject(value.error.said) &&
        typeof value.error.said.text === "string" &&
        (value.error.said.values === undefined ||
          (isPlainObject(value.error.said.values) &&
            Object.values(value.error.said.values).every(
              (one) => typeof one === "string" || typeof one === "number",
            )))))
  );
}

export function isEvent(value: unknown): value is WorkbenchEvent {
  return (
    isPlainObject(value) &&
    typeof value.event === "string" &&
    value.event !== "" &&
    !("ok" in value)
  );
}
