// @ts-check
/**
 * What the tool extensions of this folder share. This file registers nothing: it is not an extension and is not
 * listed in package.json; the extensions import it by path.
 */

/**
 * The answer of a tool: its details, and the same details as text for the model.
 * @template T
 * @param {T} details
 */
export const result = (details) => ({ content: [{ type: "text", text: JSON.stringify(details) }], details });

/**
 * The person of this session, for a tool that asks before it writes: whether there is one, and the question.
 * @param {{ hasUI?: boolean, ui: { confirm(title: string, message: string, options: { signal?: AbortSignal | undefined }): Promise<boolean> } } | undefined} ctx
 * @param {AbortSignal | undefined} signal
 */
export const dialog = (ctx, signal) => ({
  hasUI: Boolean(ctx?.hasUI),
  confirm: (/** @type {string} */ title, /** @type {string} */ message) => /** @type {NonNullable<typeof ctx>} */ (ctx).ui.confirm(title, message, { signal }),
});
