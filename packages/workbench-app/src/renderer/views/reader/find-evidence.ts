import { msg } from "@lingui/core/macro";
import { i18n } from "../../i18n/language";
import type { Offer } from "../agent/DockAgent";

/**
 * What a PDF says of the claims of the project: the agent reads both and answers with the words and their page, and the
 * person uses as evidence what they choose, with the bar of a passage.
 */
export const findEvidence = (): Offer => ({
  label: i18n._(msg`Find evidence in this PDF`),
  text: i18n._(
    msg`Read the claims of my project and this whole PDF. Which passages support or contradict one of them? For each passage give the claim, the exact words and the page. Say so if there are none.`,
  ),
});
