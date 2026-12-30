/** The grammar checker's protocol schemas (M8b). Browser-safe: no Node or harness import. */
import { array, bool, int, lit, nonEmpty, object, oneOf, str, variants } from "./schema.js";

const finding = object(
  {
    from: int(),
    to: int(),
    message: nonEmpty(),
    rule: str(),
    kind: oneOf(["spelling", "grammar"] as const),
    replacements: array(str()),
  },
  { word: nonEmpty(), here: nonEmpty() },
);

export const GRAMMAR_METHODS = {
  // Checks the text a manuscript has now, saved or not (`path` only names it; the file is not read). The first check starts
  // LTeX+ (about ten seconds) and only when it is installed. A newer check of the same `path` answers this one `superseded`.
  // Offsets are UTF-16 offsets into `text`. Nothing is applied: a replacement is text for the editor to write.
  "manuscript.grammar.check": {
    // `restart`: the person asks for LTeX+ to be started again after it ended too many times in a row.
    params: object({ path: nonEmpty(), text: str(), revision: nonEmpty() }, { restart: lit(true) }),
    result: variants("state", {
      checked: object({ revision: nonEmpty(), language: nonEmpty(), findings: array(finding) }),
      not_installed: object({ revision: nonEmpty() }),
      unavailable: object({ revision: nonEmpty(), reason: nonEmpty() }),
      superseded: object({ revision: nonEmpty() }),
    }),
  },
  // Adds a word to the project's dictionary for the project's language (`added` is false when it was there already).
  "manuscript.grammar.addWord": {
    params: object({ word: nonEmpty() }),
    result: object({ added: bool(), language: nonEmpty() }),
  },
  // The project's dictionary for the project's language, in the order the words were added; and a word taken out of it.
  "manuscript.grammar.words": {
    params: object({}),
    result: object({ language: nonEmpty(), words: array(nonEmpty()) }),
  },
  "manuscript.grammar.removeWord": {
    params: object({ word: nonEmpty() }),
    result: object({ removed: bool(), language: nonEmpty() }),
  },
  // Stops reporting one rule (its LanguageTool id) in this project, for the project's language.
  "manuscript.grammar.ignoreRule": {
    params: object({ rule: nonEmpty() }),
    result: object({ added: bool(), language: nonEmpty() }),
  },
  // Stops reporting one rule in one sentence: `here` is what the finding brought. Formulas and citations of the sentence may
  // change; its words may not.
  "manuscript.grammar.ignoreHere": {
    params: object({ here: nonEmpty() }),
    result: object({ added: bool(), language: nonEmpty() }),
  },
  // What is not reported, for the project's language: whole rules, and rules in one sentence (`sentence` with `…` where a
  // formula or a citation is). `markAgain` takes a rule or the `id` of a sentence.
  "manuscript.grammar.ignored": {
    params: object({}),
    result: object({
      language: nonEmpty(),
      rules: array(nonEmpty()),
      here: array(object({ id: nonEmpty(), rule: nonEmpty(), sentence: str() })),
    }),
  },
  "manuscript.grammar.markAgain": {
    params: object({ ignored: nonEmpty() }),
    result: object({ removed: bool(), language: nonEmpty() }),
  },
} as const;
