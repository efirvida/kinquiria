import type { DocumentStore } from "./documents";

/** What the person answered to "Save changes to X?" (files-close-unsaved.html). */
export type Answer = "save" | "discard" | "cancel";

/** The file that was not saved, and why, in the server's words. */
export interface Failure {
  readonly path: string;
  readonly reason: string;
}

/** `closed`: the tabs may close now. Otherwise they stay open with their text, and `failure` says why a save did not happen. */
export type Outcome = { closed: true } | { closed: false; failure?: Failure };

/** The page draws one form for exactly one unsaved file (#one) and another for several (#many); none is no question. */
export const shapeOf = (dirty: readonly string[]): "none" | "one" | "many" =>
  dirty.length === 0 ? "none" : dirty.length === 1 ? "one" : "many";

/**
 * Applies the answer to the unsaved files of a close. Save writes them in the order of the tabs and stops at the first that
 * fails, so nothing closes and the failure is for that file; the ones written before it stay written. Don't save and Cancel
 * write nothing. The tabs themselves are closed by the caller, on `closed: true`.
 */
export async function answerClose(
  store: Pick<DocumentStore, "state">,
  dirty: readonly string[],
  answer: Answer,
): Promise<Outcome> {
  if (answer === "cancel") return { closed: false };
  if (answer === "discard") return { closed: true };
  for (const path of dirty) {
    const document = store.state(path).document;
    if (document === undefined || !document.dirty) continue;
    await document.save();
    const after = store.state(path).document;
    if (after?.dirty)
      return {
        closed: false,
        failure: {
          path,
          reason:
            after.failure ??
            (after.conflict !== undefined
              ? "The file changed on disk after it was opened."
              : "The file was not written."),
        },
      };
  }
  return { closed: true };
}
