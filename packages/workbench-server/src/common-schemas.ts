/** The schemas that several families of the protocol share. Browser-safe: no Node import. */
import { nonEmpty, object } from "./schema.js";

export const empty = object({});

export const libraryId = nonEmpty();

export const TASK_STATES = ["queued", "running", "done", "failed", "cancelled"] as const;

export { isPlainObject as isRecord } from "@kinquiria/core/guards";

export const revision = nonEmpty();
