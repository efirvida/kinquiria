import type { UnsavedDocument } from "../../unsaved";

/** What the person answered to "Save changes to X?" (files-close-unsaved.html). */
export type Answer = "save" | "discard" | "cancel";

/** The document that was not saved, and why, in the server's words. */
export interface Failure {
  readonly path: string;
  readonly reason: string;
}

/** `closed`: what was asked may go on now. Otherwise everything stays open with its edits, and `failure` says why a save did not happen. */
export type Outcome = { closed: true } | { closed: false; failure?: Failure };

/** The page draws one form for exactly one unsaved document (#one) and another for several (#many); none is no question. */
export const shapeOf = (dirty: readonly unknown[]): "none" | "one" | "many" =>
  dirty.length === 0 ? "none" : dirty.length === 1 ? "one" : "many";

/**
 * Applies the answer to the documents of a question. Save writes them in the order listed, each by its own save, and stops at
 * the first that fails, so nothing goes on and the failure is for that document; the ones written before it stay written.
 * Don't save and Cancel write nothing. Dropping what Don't save leaves is the caller's, as is going on after `closed: true`.
 */
export async function answerClose(
  documents: readonly Pick<UnsavedDocument, "path" | "dirty" | "save">[],
  answer: Answer,
): Promise<Outcome> {
  if (answer === "cancel") return { closed: false };
  if (answer === "discard") return { closed: true };
  for (const document of documents) {
    if (!document.dirty()) continue;
    const reason = await document.save();
    if (reason !== undefined && document.dirty())
      return { closed: false, failure: { path: document.path, reason } };
  }
  return { closed: true };
}
