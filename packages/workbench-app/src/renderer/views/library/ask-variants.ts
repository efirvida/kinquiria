import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/runtime-macro";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { messageOf, refusalOf } from "../../bridge/refusal.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";

type Request = (
  method: "keywords.variants.ask",
  params: Methods["keywords.variants.ask"]["params"],
) => Promise<Methods["keywords.variants.ask"]["result"]>;

export type AskOutcome =
  | { readonly state: "started"; readonly taskId: string }
  /** No model is connected: the reason is the server's, in words (what to do in Settings). */
  | { readonly state: "unavailable"; readonly reason: string }
  | { readonly state: "failed"; readonly reason: string };

/**
 * "Ask the agent for variants": start the background task for a keyword or a preferred term. It binds nothing;
 * the answers arrive later as proposals in the Review queue. Refusals are returned, never swallowed.
 */
export async function askVariants(
  request: Request,
  normalForm: string,
  libraryId: string | null,
): Promise<AskOutcome> {
  try {
    const { taskId } = await request("keywords.variants.ask", {
      normalForm,
      ...(libraryId === null ? {} : { libraryId }),
    });
    return { state: "started", taskId };
  } catch (error) {
    return {
      state: refusalOf(error).code === "agent_unavailable" ? "unavailable" : "failed",
      reason: messageOf(error),
    };
  }
}

type GroupingsRequest = (
  method: "keywords.groupings.ask",
  params: Methods["keywords.groupings.ask"]["params"],
) => Promise<Methods["keywords.groupings.ask"]["result"]>;

export type GroupingsOutcome =
  | { readonly state: "started"; readonly taskId: string; readonly keywordCount: number }
  | { readonly state: "unavailable"; readonly reason: string }
  | { readonly state: "failed"; readonly reason: string };

/** What a person does when no model answers; the server's own reason may not say where. */
const settingsHint = () => i18n._(msg`Connect a model in Settings › Models.`);

/**
 * "Ask the agent" in the Review queue: start the background task that groups a library's keywords into preferred
 * terms. It binds nothing; the proposals arrive in the queue, with the answers that flipped or abstained labelled.
 */
export async function askGroupings(
  request: GroupingsRequest,
  libraryId: string | null,
): Promise<GroupingsOutcome> {
  try {
    const { taskId, keywordCount } = await request(
      "keywords.groupings.ask",
      libraryId === null ? {} : { libraryId },
    );
    return { state: "started", taskId, keywordCount };
  } catch (error) {
    const reason = messageOf(error);
    if (refusalOf(error).code !== "agent_unavailable") return { state: "failed", reason };
    return {
      state: "unavailable",
      reason: /Settings/.test(reason) ? reason : `${reason.replace(/\.?$/, ".")} ${settingsHint()}`,
    };
  }
}
