import { i18n } from "@lingui/core";
import { SERVER_SENTENCES } from "./server-sentences";

/**
 * A sentence of the server in the person's language (ADR-0076 decision 5). The server sends the sentence as it is
 * written in its code, with `{names}`, and the values that go there; the sentences are listed from that code into
 * `server-sentences.ts`, so they are translated with the rest. Nothing when the sentence is not in the list (a server
 * newer than this page): the caller then shows the English text that came with it.
 */
export function sayHere(said: unknown): string | undefined {
  if (typeof said !== "object" || said === null) return undefined;
  const { text, values } = said as { text?: unknown; values?: unknown };
  if (typeof text !== "string" || !Object.hasOwn(SERVER_SENTENCES, text)) return undefined;
  const sentence = SERVER_SENTENCES[text];
  if (sentence?.id === undefined) return undefined;
  return i18n._(
    sentence.id,
    typeof values === "object" && values !== null ? (values as Record<string, unknown>) : {},
    { message: sentence.message ?? text },
  );
}

/** A sentence that a remote service says of itself, in the person's language; a name, or one of another version, as it came. */
export const saySentence = (text: string, values: Readonly<Record<string, unknown>> = {}): string =>
  sayHere({ text, values }) ??
  text.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
