import { LOCATOR_REASONS, NO_QUOTE_LIMIT } from "@kinquiria/core";
import { toSay } from "./errors.js";

/**
 * What the records keep of the check of a passage is written for the format, with its terms. A person reads this instead.
 * A record keeps its own text: only what is shown changes.
 */
const WORDS: Readonly<Record<keyof typeof LOCATOR_REASONS, string>> = {
  notAttempted: toSay("The passage was not looked for."),
  noAsset: toSay("The file of this source is not here, so the passage could not be looked for."),
  noPlace: toSay("The source has no such page or place."),
  inPlace: toSay("These words are in the source, in the place it says."),
  elsewhere: toSay("These words are in the source, but in another place."),
  nowhere: toSay(
    "These words were not found. The text of the page may be hard to read, so this does not say that they are missing.",
  ),
  ambiguous: toSay(
    "These words are in more than one place. Look at the page to say which one it is.",
  ),
  noQuote: toSay("The place is in the source."),
};
const NO_QUOTE = toSay("There were no words to compare, only the place.");

const said: ReadonlyMap<string, string> = new Map([
  ...Object.entries(LOCATOR_REASONS).map(
    ([key, reason]) => [reason, WORDS[key as keyof typeof WORDS]] as const,
  ),
  [NO_QUOTE_LIMIT, NO_QUOTE],
]);

/** A reason or a limit of a check in plain words; what somebody wrote stays as it is. */
export const inPlainWords = (text: string): string => said.get(text) ?? text;
