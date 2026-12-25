import type { ExistingKeyword } from "./keyword-provenance-methods.js";

/** A map that has a note on its canvas, a note that links to it, a manuscript that names it, or a claim (`path` is its id) it is evidence of. */
export interface NoteUse {
  readonly kind: "map" | "note" | "manuscript" | "claim";
  readonly path: string;
  readonly title: string;
}

/** The params did not fit the method's schema, or a value in them was out of range. */
export class InvalidParams extends Error {}

/** What a client may act on besides the code: never parse `message` for it. */
export type ErrorData =
  /** The file's current revision, for `conflict`. */
  | { readonly revision: string }
  /** What a new keyword collides with, for `duplicate_keyword`. */
  | { readonly existing: ExistingKeyword }
  /** What still uses a note, for a refused deletion. */
  | { readonly uses: readonly NoteUse[] };

/**
 * A refusal the person can act on. `code` is part of the protocol; `message` is shown; `data` is
 * the structured detail a client reads instead of the message.
 */
export class MethodError extends Error {
  readonly code: string;
  readonly data: ErrorData | undefined;
  constructor(code: string, message: string, data?: ErrorData) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

/** A provider is connected and nobody chose a model: the person does it in Settings › Models. */
export const modelNotChosen = (): MethodError =>
  new MethodError("model_not_chosen", "Choose a model for the agent in Settings.");

/**
 * Library and harness errors are plain `Error`s with fixed texts. System errors (they carry a
 * `code`), parse errors and anything else can echo paths or file contents, so they never leave.
 */
export function safeMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  if ("code" in error || error instanceof SyntaxError || error instanceof TypeError)
    return fallback;
  return error.message.length > 0 && error.message.length <= 200 ? error.message : fallback;
}

/** Run a domain operation: its own refusals become `rejected`, a missing path `not_found`. */
export function domain<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof MethodError || error instanceof InvalidParams) throw error;
    if (error instanceof Error && (error as NodeJS.ErrnoException).code === "ENOENT")
      throw new MethodError("not_found", "not found");
    const message = safeMessage(error, "");
    if (message !== "") throw new MethodError("rejected", message);
    throw error;
  }
}

export async function domainAsync<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    return domain(() => {
      throw error;
    });
  }
}
