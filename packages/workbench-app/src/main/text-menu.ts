import type { MenuItemConstructorOptions } from "electron";
import type { Kind } from "./open-dialogs.js";

/** What the page says of the person's language: the menu of a text and the dialogs are of the system, and their words are of the catalogues. */
export interface Writing {
  /** The language of the interface. */
  readonly language: string;
  readonly words: Readonly<Record<Word, string>>;
}
const WORDS = [
  "cut",
  "copy",
  "paste",
  "selectAll",
  "addWord",
  "references",
  "fullTexts",
  "vocabularies",
  "reviewFiles",
  "libraries",
  "allFiles",
] as const satisfies readonly (Kind | "cut" | "copy" | "paste" | "selectAll" | "addWord")[];
type Word = (typeof WORDS)[number];

export function writingOf(params: unknown): Writing | undefined {
  const { language, words } = (params ?? {}) as { language?: unknown; words?: unknown };
  if (typeof language !== "string" || typeof words !== "object" || words === null) return undefined;
  const said = words as Record<string, unknown>;
  if (!WORDS.every((word) => typeof said[word] === "string" && said[word] !== "")) return undefined;
  return {
    language,
    words: Object.fromEntries(
      WORDS.map((word) => [word, String(said[word]).slice(0, 80)]),
    ) as Record<Word, string>,
  };
}

/** The dictionaries a text is looked at with: the person's language and English, in which so much of science is written. */
export function dictionaries(language: string, available: readonly string[]): string[] {
  const of = (wanted: string) =>
    available.find((one) => one === wanted) ??
    available.find((one) => one.startsWith(`${wanted}-`));
  const all = [language === "en" ? undefined : of(language), of("en-US")].filter(
    (one) => one !== undefined,
  );
  return [...new Set(all)];
}

interface Pressed {
  readonly isEditable: boolean;
  readonly selectionText: string;
  readonly misspelledWord: string;
  readonly dictionarySuggestions: readonly string[];
  readonly editFlags: {
    readonly canCut: boolean;
    readonly canCopy: boolean;
    readonly canPaste: boolean;
    readonly canSelectAll: boolean;
  };
}

/** What the right button offers over a field, or over a text that is selected, where the page has no menu of its own (ADR-0109 item 10). */
export function textMenu(
  { isEditable, selectionText, misspelledWord, dictionarySuggestions, editFlags }: Pressed,
  words: Pick<Writing["words"], "cut" | "copy" | "paste" | "selectAll" | "addWord">,
  act: { replace(word: string): void; learn(word: string): void },
): MenuItemConstructorOptions[] {
  if (!isEditable) return selectionText.trim() === "" ? [] : [{ role: "copy", label: words.copy }];
  return [
    ...(misspelledWord === ""
      ? []
      : ([
          ...dictionarySuggestions
            .slice(0, 5)
            .map((word) => ({ label: word, click: () => act.replace(word) })),
          { label: words.addWord, click: () => act.learn(misspelledWord) },
          { type: "separator" },
        ] satisfies MenuItemConstructorOptions[])),
    { role: "cut", label: words.cut, enabled: editFlags.canCut },
    { role: "copy", label: words.copy, enabled: editFlags.canCopy },
    { role: "paste", label: words.paste, enabled: editFlags.canPaste },
    { type: "separator" },
    { role: "selectAll", label: words.selectAll, enabled: editFlags.canSelectAll },
  ];
}
