import { type Sentence as Said, SaidError, sayIt } from "@kinquiria/core";
import type { ExistingKeyword } from "./keyword-provenance-methods.js";

export type { Said };
export { sayIt };

/** A map that has a note on its canvas, a note that links to it, a manuscript that names it, or a claim (`path` is its id) it is evidence of. */
export interface NoteUse {
  readonly kind: "map" | "note" | "manuscript" | "claim" | "conversation";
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
  /** The sentence as it was written, for an interface that says it in another language. */
  readonly said: Said | undefined;
  constructor(code: string, message: string, data?: ErrorData, said?: Said) {
    super(message);
    this.code = code;
    this.data = data;
    this.said = said;
  }
}

/**
 * A refusal whose sentence the interface can write in the person's language (ADR-0076 decision 5): the message is
 * the English sentence, and the sentence with its `{names}` and their values travels beside it. `text` is written
 * here as a literal, never built, so that the sentences of the server can be listed and translated.
 */
export const refusal = (
  code: string,
  text: string,
  values?: Readonly<Record<string, string | number>>,
  data?: ErrorData,
): MethodError => {
  const said: Said = values === undefined ? { text } : { text, values };
  return new MethodError(code, sayIt(said), data, said);
};

/**
 * A sentence that is not a refusal and that the interface also writes in the person's language: it is written as one plain
 * text, with `{names}`, and listed with those of the refusals.
 */
export const toSay = (text: string): string => text;

/** A provider is connected and nobody chose a model: the person does it in Settings › Models. */
export const modelNotChosen = (): MethodError =>
  refusal("model_not_chosen", "Choose a model for the agent in Settings.");

/**
 * Library and harness errors are plain `Error`s with fixed texts. System errors (they carry a
 * `code`), parse errors and anything else can echo paths or file contents, so they never leave.
 */
export function safeMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  // A refusal of the application is written for the person, and its code is its own.
  if (error instanceof MethodError) return error.message;
  if ("code" in error || error instanceof SyntaxError || error instanceof TypeError)
    return fallback;
  return error.message.length > 0 && error.message.length <= 200 ? error.message : fallback;
}

/** What a package under the server refuses in words, as a refusal of the protocol; anything else as it came. */
export const saidRefusal = (error: unknown): unknown =>
  error instanceof SaidError
    ? new MethodError("rejected", error.message, undefined, error.said)
    : error;

/** The same for what cannot be done yet, told by its sentence. */
export const cannotYet = (said: Said): MethodError =>
  new MethodError("rejected", sayIt(said), undefined, said);

/** What was asked for is not there. */
export const notFound = (): MethodError =>
  refusal("not_found", "This was not found. It may have been moved, renamed or deleted.");

/** Run a domain operation: its own refusals become `rejected`, a missing path `not_found`. */
export function domain<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof MethodError || error instanceof InvalidParams) throw error;
    if (error instanceof SaidError) throw saidRefusal(error);
    if (error instanceof Error && (error as NodeJS.ErrnoException).code === "ENOENT")
      throw notFound();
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
