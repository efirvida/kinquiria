/**
 * Options for a model call made from inside a running tool (a screening judge, a claim extraction).
 *
 * The tool runs inside the conversation's own turn. A provider that serves one request per
 * conversation (the Claude bridge) refuses a second request in that conversation until the tool
 * returns, so the nested call must be a conversation of its own: a fresh session id runs it apart,
 * and no cache retention marks it one-shot, so the provider forgets it once it answers.
 */
import { randomUUID } from "node:crypto";

export interface NestedCallOptions {
  readonly sessionId: string;
  readonly cacheRetention: "none";
}

export function nestedCallOptions(): NestedCallOptions {
  return { sessionId: `kinquiria-nested-${randomUUID()}`, cacheRetention: "none" };
}

/** The parts of a model's answer this reads. */
export interface NestedAnswer {
  readonly stopReason: string;
  readonly content: readonly { readonly type: string; readonly text?: string }[];
}

/**
 * The text of a finished answer to a nested call, or undefined when the answer is not one: it did not stop on its
 * own, it holds something other than text and thinking (a tool call), or it has no text. A model that thinks puts
 * its thinking before the text; the thinking is not the answer and is left out.
 */
export function nestedAnswerText(response: NestedAnswer): string | undefined {
  if (response.stopReason !== "stop") return undefined;
  if (response.content.some((c) => c.type !== "text" && c.type !== "thinking")) return undefined;
  const text = response.content
    .filter((c) => c.type === "text")
    .map((c) => c.text ?? "")
    .join("");
  return text.trim() === "" ? undefined : text;
}

/** A picture that goes with the words, in base64. */
export interface NestedPicture {
  readonly data: string;
  readonly mimeType: string;
}

/** The request of a nested call: one instruction and one user message. */
export interface NestedRequest {
  readonly systemPrompt: string;
  readonly messages: [
    {
      readonly role: "user";
      readonly content: readonly [
        { readonly type: "text"; readonly text: string },
        ...({ readonly type: "image" } & NestedPicture)[],
      ];
      readonly timestamp: number;
    },
  ];
}

/**
 * A nested call's request. The instruction is the system prompt and also opens the user message: a provider may
 * drop a caller's system prompt (the Claude bridge sends Claude Code's own), and then the model never learns the
 * answer it must give.
 */
export function nestedRequest(
  system: string,
  user: string,
  now = Date.now(),
  picture?: NestedPicture,
): NestedRequest {
  return {
    systemPrompt: system,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: `${system}\n\n${user}` },
          ...(picture === undefined ? [] : [{ type: "image" as const, ...picture }]),
        ],
        timestamp: now,
      },
    ],
  };
}
