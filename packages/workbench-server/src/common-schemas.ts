/** The schemas that several families of the protocol share. Browser-safe: no Node import. */
import { nonEmpty, object } from "./schema.js";

export const empty = object({});

export const libraryId = nonEmpty();

export const TASK_STATES = ["queued", "running", "done", "failed", "cancelled"] as const;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const revision = nonEmpty();
