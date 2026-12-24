/**
 * What the grammar checker keeps in the project (M8b): the words the person added to the dictionary and the rules they
 * ignore, each under the language they were chosen for (LTeX+ takes both per language). One file in the application's
 * folder, `grammar.json`, found through the layout module, never by a path string.
 *
 * The file is small and read on demand, so a person's edit with a text editor is honoured at the next check; it is rewritten
 * whole and atomically. A file that does not parse is refused and left as it is, never overwritten by a guess.
 */
import { layoutPath } from "@kinquiria/core";
import { MethodError } from "./errors.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

export interface GrammarFile {
  /** Language code -> the words, in the order they were added. */
  readonly dictionary: Readonly<Record<string, readonly string[]>>;
  /** Language code -> the LanguageTool rule ids that are not reported. */
  readonly ignoredRules: Readonly<Record<string, readonly string[]>>;
}

const MAX_WORDS = 20_000;
const MAX_WORD = 100;
const RULE_ID = /^[A-Za-z0-9_.:-]{1,120}$/;

const listsOf = (value: unknown): Record<string, string[]> => {
  const out: Record<string, string[]> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [language, list] of Object.entries(value)) {
    if (Array.isArray(list)) out[language] = list.filter((x): x is string => typeof x === "string");
  }
  return out;
};

export function createGrammarStore(options: { projectDir: string }) {
  const path = layoutPath(options.projectDir, "applicationFolder", "grammar.json");
  const read = (): GrammarFile => {
    const data = readConfiguration(path) as { dictionary?: unknown; ignoredRules?: unknown };
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new MethodError("rejected", "The grammar file of this project is not valid.");
    return { dictionary: listsOf(data.dictionary), ignoredRules: listsOf(data.ignoredRules) };
  };
  const write = (file: GrammarFile) => writeConfiguration(path, file);
  const add = (
    kind: "dictionary" | "ignoredRules",
    language: string,
    item: string,
  ): { added: boolean } => {
    const file = read();
    const list = file[kind][language] ?? [];
    if (list.includes(item)) return { added: false };
    if (kind === "dictionary" && list.length >= MAX_WORDS)
      throw new MethodError("rejected", "The project dictionary is full.");
    write({ ...file, [kind]: { ...file[kind], [language]: [...list, item] } });
    return { added: true };
  };
  return {
    path,
    read,
    /** The words and rules for one language. */
    forLanguage(language: string): { words: readonly string[]; rules: readonly string[] } {
      const file = read();
      return { words: file.dictionary[language] ?? [], rules: file.ignoredRules[language] ?? [] };
    },
    addWord(language: string, word: string): { added: boolean } {
      const clean = word.trim();
      if (
        clean === "" ||
        clean.length > MAX_WORD ||
        [...clean].some((c) => c.charCodeAt(0) < 32 || /\s/.test(c)) ||
        /^[:+-]/.test(clean)
      )
        throw new MethodError("rejected", "A dictionary entry is one word.");
      return add("dictionary", language, clean);
    },
    removeWord(language: string, word: string): { removed: boolean } {
      const file = read();
      const words = file.dictionary[language] ?? [];
      if (!words.includes(word)) return { removed: false };
      const kept = words.filter((one) => one !== word);
      write({ ...file, dictionary: { ...file.dictionary, [language]: kept } });
      return { removed: true };
    },
    ignoreRule(language: string, rule: string): { added: boolean } {
      if (!RULE_ID.test(rule))
        throw new MethodError("rejected", "That is not a rule of the checker.");
      return add("ignoredRules", language, rule);
    },
  };
}
export type GrammarStore = ReturnType<typeof createGrammarStore>;
