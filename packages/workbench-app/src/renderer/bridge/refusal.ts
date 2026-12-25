/** What a refusal from the bridge says and carries. Pure, so tests and non-React modules can use it. */
/** A provider is connected and no model was chosen: `ui/AgentModel.tsx` says it with the link to where that is done. */
export const MODEL_NOT_CHOSEN = "Choose a model for the agent in Settings.";

/** The bridge rejects with `code: message`; the person reads the message. */
export function messageOf(error: unknown): string {
  if (refusalOf(error).code === "model_not_chosen") return MODEL_NOT_CHOSEN;
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^[a-z_]+: /, "");
}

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
