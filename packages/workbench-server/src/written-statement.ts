/** A statement of the kind a journal asks for, suggested in a manuscript before its references. A person accepts it. */
import { anchorOf, joinDocument, sectionsOf } from "@kinquiria/formats";
import { suggestChange } from "@kinquiria/harness";
import { refusal } from "./errors.js";
import { AFTER_TEXT } from "./from-records.js";
import { asLatex } from "./submission-statement.js";
import type { SuggestionsService } from "./suggestions.js";

const same = (a: string, b: string) =>
  a.trim().localeCompare(b.trim(), undefined, { sensitivity: "base" }) === 0;

/** The id of the suggestion. `rejected` when the manuscript has no end, or has a section with that title. */
export function suggestStatement(
  { path, text }: { readonly path: string; readonly text: string },
  { title, words }: { readonly title: string; readonly words: string },
  options: {
    readonly suggestions: Pick<SuggestionsService, "where">;
    readonly author: string;
    readonly now: () => Date;
  },
): string {
  const { visible } = joinDocument(path, new Map([[path, text]]));
  if (sectionsOf(visible).some((one) => same(one.title, title)))
    throw refusal("rejected", "The manuscript has a section “{title}” already.", { title });
  const before = AFTER_TEXT.exec(visible);
  if (before === null) throw refusal("rejected", "the end of the manuscript was not found");
  const quote = text.slice(before.index, before.index + before[0].length).trimEnd();
  return suggestChange(
    {
      ...options.suggestions.where,
      target: path,
      change: {
        type: "replace",
        quote,
        prefix: "",
        suffix: "",
        replacement: `\\section*{${asLatex(title)}}\n${asLatex(words)}\n\n${quote}`,
      },
      anchor: anchorOf(text, before.index, before.index + quote.length),
    },
    { author: options.author, now: options.now },
  ).id;
}
