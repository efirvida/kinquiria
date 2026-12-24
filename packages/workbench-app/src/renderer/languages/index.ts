import { msg } from "@lingui/core/runtime-macro";
import type { languages } from "monaco-editor/editor/editor.api";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../i18n/language.ts";

/** What Monaco needs to colour and edit a language: its configuration and its Monarch tokenizer. */
export interface LanguageSyntax {
  readonly conf?: languages.LanguageConfiguration;
  readonly language: languages.IMonarchLanguage;
}

export interface LanguageDef {
  /** Monaco's language id. */
  readonly id: string;
  /** Its own name; `nameOf` says it in the language of the person. */
  readonly label: string;
  readonly extensions: readonly string[];
  /** Absent for plain text. Loaded the first time a file of the language is open, so it stays out of every other chunk. */
  readonly load?: () => Promise<LanguageSyntax>;
}

/**
 * The languages of the text editor (ADR-0060 §6): plain, Markdown, JSON, Python and LaTeX. To add one, add a line here;
 * Monarch tokenizers of Monaco's own definitions are imported from its package, the others live in this folder.
 */
export const LANGUAGES: readonly LanguageDef[] = [
  { id: "plaintext", label: "Plain text", extensions: [".txt", ".log", ".text"] },
  {
    id: "markdown",
    label: "Markdown",
    extensions: [".md", ".markdown", ".mdown"],
    load: () => import("monaco-editor/languages/definitions/markdown/markdown"),
  },
  { id: "json", label: "JSON", extensions: [".json", ".jsonc"], load: () => import("./json") },
  {
    id: "python",
    label: "Python",
    extensions: [".py", ".pyw", ".pyi"],
    load: () => import("monaco-editor/languages/definitions/python/python"),
  },
  {
    id: "latex",
    label: "LaTeX",
    extensions: [".tex", ".sty", ".cls", ".bbl"],
    load: async () => {
      const { latex } = await import("./latex");
      const { conf, ...language } = latex;
      return { conf, language };
    },
  },
];

const PLAIN = LANGUAGES[0] as LanguageDef;

/** The language of a path, by its extension; plain text when no language claims it. */
export function languageOf(path: string): LanguageDef {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const dot = name.lastIndexOf(".");
  const extension = dot <= 0 ? "" : name.slice(dot);
  return LANGUAGES.find((language) => language.extensions.includes(extension)) ?? PLAIN;
}

/** The name of a language as the screen shows it: only the plain text has one to translate. */
export const nameOf = (language: LanguageDef): string =>
  language.id === PLAIN.id ? i18n._(msg`Plain text`) : language.label;
