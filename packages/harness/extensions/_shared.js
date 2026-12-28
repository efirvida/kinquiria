// @ts-check
/**
 * What the tool extensions of this folder share. This file registers nothing: it is not an extension and is not
 * listed in package.json; the extensions import it by path.
 */

export { toolResult as result } from "../dist/index.js";

/**
 * Gives the instructions of the agent a section of its own. Pi sends again only the section that changed, after what was
 * said; to answer with the whole text would write it all again, and the provider would read the conversation as new.
 * What changes as the person works is not an instruction: it goes as a message (see `tellOnce`).
 * @param {{ systemPromptOptions: { sections: Record<string, string> } }} event
 * @param {string} name
 * @param {string} text
 */
export const instruct = (event, name, text) => { event.systemPromptOptions.sections[name] = text.trim(); };

/**
 * A message for this turn, when the session does not hold it already: nothing is said twice in a row, also in a session
 * that is opened again.
 * @param {{ sessionManager?: { getBranch?(): readonly { type: string, customType?: string, content?: unknown }[] } } | undefined} ctx
 * @param {string} customType
 * @param {string} content
 */
export const tellOnce = (ctx, customType, content) => {
  const told = (ctx?.sessionManager?.getBranch?.() ?? []).findLast((entry) => entry.type === "custom_message" && entry.customType === customType);
  return told?.content === content ? undefined : { message: { customType, content, display: false } };
};

/**
 * The person of this session, for a tool that asks before it writes: whether there is one, and the question.
 * @param {{ hasUI?: boolean, ui: { confirm(title: string, message: string, options: { signal?: AbortSignal | undefined }): Promise<boolean> } } | undefined} ctx
 * @param {AbortSignal | undefined} signal
 */
export const dialog = (ctx, signal) => ({
  hasUI: Boolean(ctx?.hasUI),
  confirm: (/** @type {string} */ title, /** @type {string} */ message) => /** @type {NonNullable<typeof ctx>} */ (ctx).ui.confirm(title, message, { signal }),
});
