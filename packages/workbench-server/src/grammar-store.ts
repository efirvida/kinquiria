/**
 * What the grammar checker keeps in the project (M8b): the words the person added to the dictionary and the rules they
 * ignore, each under the language they were chosen for (LTeX+ takes both per language). One file in the application's
 * folder, `grammar.json`, found through the layout module, never by a path string.
 *
 * The file is small and read on demand, so a person's edit with a text editor is honoured at the next check; it is rewritten
 * whole and atomically. A file that does not parse is refused and left as it is, never overwritten by a guess.
 */
import { layoutPath } from "@kinquiria/core";
import { refusal } from "./errors.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

export interface GrammarFile {
  /** Language code -> the words, in the order they were added. */
  readonly dictionary: Readonly<Record<string, readonly string[]>>;
  /** Language code -> the LanguageTool rule ids that are not reported. */
  readonly ignoredRules: Readonly<Record<string, readonly string[]>>;
  /** Language code -> the sentences where a rule is not reported, each the line of JSON LTeX+ made for it. */
  readonly ignoredHere: Readonly<Record<string, readonly string[]>>;
}
type Kind = keyof GrammarFile;
/** What a line of LTeX+ says it hides: a rule, in the sentence its expression matches. */
export interface IgnoredHere {
  readonly rule: string;
  readonly sentence: string;
}

const MAX_WORDS = 20_000;
const MAX_WORD = 100;
const MAX_HERE = 20_000;
const RULE_ID = /^[A-Za-z0-9_.:-]{1,120}$/;

const isWord = (text: string): boolean =>
  text !== "" &&
  text.length <= MAX_WORD &&
  ![...text].some((c) => c.charCodeAt(0) < 32 || /\s/.test(c)) &&
  !/^[:+-]/.test(text);

/** The line LTeX+ writes for a hidden finding, read; `undefined` when it is not one. */
export function ignoredHere(line: string): IgnoredHere | undefined {
  if (line.length > MAX_HERE) return undefined;
  let read: Partial<IgnoredHere> | null;
  try {
    read = JSON.parse(line);
  } catch {
    return undefined;
  }
  const { rule, sentence } = read ?? {};
  if (typeof rule !== "string" || !RULE_ID.test(rule) || typeof sentence !== "string")
    return undefined;
  // `^\Qwords \E(?:Dummy|…)[0-9]+\Q more words.\E$`: a formula or a citation stands between `\E` and `\Q`.
  const words = sentence.replace(/^\^?(\\Q)?|(\\E)?\$?$/g, "").replace(/\\E.*?\\Q/g, "…");
  return { rule, sentence: words };
}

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
    const data = readConfiguration(path) as {
      dictionary?: unknown;
      ignoredRules?: unknown;
      ignoredHere?: unknown;
    };
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw refusal("rejected", "The grammar file of this project is not valid.");
    return {
      dictionary: listsOf(data.dictionary),
      ignoredRules: listsOf(data.ignoredRules),
      ignoredHere: listsOf(data.ignoredHere),
    };
  };
  const write = (file: GrammarFile) => writeConfiguration(path, file);
  const add = (kind: Kind, language: string, item: string): { added: boolean } => {
    const file = read();
    const list = file[kind][language] ?? [];
    if (list.includes(item)) return { added: false };
    if (list.length >= MAX_WORDS) throw refusal("rejected", "This list of the project is full.");
    write({ ...file, [kind]: { ...file[kind], [language]: [...list, item] } });
    return { added: true };
  };
  const remove = (kind: Kind, language: string, item: string): { removed: boolean } => {
    const file = read();
    const list = file[kind][language] ?? [];
    if (!list.includes(item)) return { removed: false };
    const kept = list.filter((one) => one !== item);
    write({ ...file, [kind]: { ...file[kind], [language]: kept } });
    return { removed: true };
  };
  /** Lines from a list made elsewhere: those that do not count as one are left out, and so is what does not fit. */
  const bring = (
    kind: Kind,
    language: string,
    lines: readonly string[],
    counts: (line: string) => boolean,
  ): void => {
    const file = read();
    const kept = new Set(file[kind][language] ?? []);
    for (const line of lines) {
      const clean = line.trim();
      if (counts(clean) && kept.size < MAX_WORDS) kept.add(clean);
    }
    if (kept.size > 0) write({ ...file, [kind]: { ...file[kind], [language]: [...kept] } });
  };
  return {
    path,
    read,
    /** The words, the rules and the sentences for one language. */
    forLanguage(language: string): Record<"words" | "rules" | "here", readonly string[]> {
      const file = read();
      return {
        words: file.dictionary[language] ?? [],
        rules: file.ignoredRules[language] ?? [],
        here: file.ignoredHere[language] ?? [],
      };
    },
    addWord(language: string, word: string): { added: boolean } {
      const clean = word.trim();
      if (!isWord(clean)) throw refusal("rejected", "A dictionary entry is one word.");
      return add("dictionary", language, clean);
    },
    bringWords: (language: string, words: readonly string[]) =>
      bring("dictionary", language, words, isWord),
    bringRules: (language: string, rules: readonly string[]) =>
      bring("ignoredRules", language, rules, (rule) => RULE_ID.test(rule)),
    bringHere: (language: string, lines: readonly string[]) =>
      bring("ignoredHere", language, lines, (line) => ignoredHere(line) !== undefined),
    removeWord: (language: string, word: string) => remove("dictionary", language, word),
    ignoreRule(language: string, rule: string): { added: boolean } {
      if (!RULE_ID.test(rule)) throw refusal("rejected", "That is not a rule of the checker.");
      return add("ignoredRules", language, rule);
    },
    ignoreHere(language: string, line: string): { added: boolean } {
      if (ignoredHere(line) === undefined)
        throw refusal("rejected", "That is not a sentence of the checker.");
      return add("ignoredHere", language, line);
    },
    /** A rule of the whole project, or the line of one sentence, is reported again. */
    markAgain: (language: string, item: string) =>
      remove(RULE_ID.test(item) ? "ignoredRules" : "ignoredHere", language, item),
  };
}
export type GrammarStore = ReturnType<typeof createGrammarStore>;
