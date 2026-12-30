/** What a refusal from the bridge says and carries. Pure, so tests and non-React modules can use it. */

/**
 * Writes a sentence the server sent in the person's language (`i18n/server-said.ts`). The page gives it when it
 * starts; without it (a test, a module with no page) the English text that came with the refusal is shown.
 */
let sayHere: (said: unknown) => string | undefined = () => undefined;
export function saysWith(say: (said: unknown) => string | undefined): void {
  sayHere = say;
}

/** A sentence that the server wrote in what it answers; one that is not of its list, or a name, stays as it came. */
export const sayPlain = (text: string): string => sayHere({ text }) ?? text;

/** A provider is connected and no model was chosen: `ui/AgentModel.tsx` says it with the link to where that is done. */
export const MODEL_NOT_CHOSEN = "Choose a model for the agent in Settings.";

/** The bridge rejects with `code: message`; the person reads the message. */
export function messageOf(error: unknown): string {
  if (refusalOf(error).code === "model_not_chosen") return MODEL_NOT_CHOSEN;
  // A sentence the server sent with its values is written here, in the person's language.
  const said =
    typeof error === "object" && error !== null && "said" in error ? error.said : undefined;
  const here = sayHere(said);
  if (here !== undefined) return here;
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^[a-z_]+: /, "");
}

/** What one of several was refused with, as the error its own request would have thrown. */
export const refusedAs = (refused: { readonly code: string; readonly message: string }): Error =>
  Object.assign(new Error(refused.message), refused);

/**
 * What a client acts on in a refusal: the `code`, and for a conflict the file's current revision.
 * Both survive the transport (browser mode) and the preload (Electron) as properties of the error.
 */
export function refusalOf(error: unknown): { code?: string; revision?: string } {
  if (typeof error !== "object" || error === null) return {};
  const { code, data } = error as { code?: unknown; data?: unknown };
  const revision =
    typeof data === "object" && data !== null && "revision" in data ? data.revision : undefined;
  return {
    ...(typeof code === "string" ? { code } : {}),
    ...(typeof revision === "string" ? { revision } : {}),
  };
}

/** The line that the person can try in a terminal, when the refusal came with one. */
export function lineOf(error: unknown): string | undefined {
  const said =
    typeof error === "object" && error !== null && "said" in error ? error.said : undefined;
  const line = (said as { values?: { line?: unknown } } | undefined)?.values?.line;
  return typeof line === "string" ? line : undefined;
}
