/**
 * The one form of what a tool gives back (ADR-0091 decision 3): its data, and the same data as text for the model. A tool that
 * refuses throws, with a sentence that says what to do: Pi hands it to the model marked as an error, never as data.
 */
export interface ToolAnswer<T = unknown> {
  readonly content: { type: "text"; text: string }[];
  readonly details: T;
}
export const toolResult = <T>(details: T): ToolAnswer<T> => ({
  content: [{ type: "text", text: JSON.stringify(details) }],
  details,
});
