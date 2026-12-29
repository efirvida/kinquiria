import { msg } from "@lingui/core/runtime-macro";
import type { languages } from "monaco-editor/editor/editor.api";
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
  /** Code or data, not prose: the editor offers the words of the file and shows where a name is used. */
  readonly code?: true;
  /** Absent for plain text. Loaded the first time a file of the language is open, so it stays out of every other chunk. */
  readonly load?: () => Promise<LanguageSyntax>;
}

/**
 * The languages of the text editor (ADR-0060 §6), the ones a research project has. To add one, add a line here;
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
  {
    id: "json",
    label: "JSON",
    extensions: [".json", ".jsonc", ".ipynb", ".canvas"],
    code: true,
    load: () => import("./json"),
  },
  {
    id: "python",
    label: "Python",
    extensions: [".py", ".pyw", ".pyi"],
    code: true,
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
  { id: "lean4", label: "Lean", extensions: [".lean"], code: true, load: () => import("./lean") },
  { id: "bibtex", label: "BibTeX", extensions: [".bib"], load: () => import("./bibtex") },
  {
    id: "r",
    label: "R",
    extensions: [".r"],
    code: true,
    load: () => import("monaco-editor/languages/definitions/r/r"),
  },
  {
    id: "julia",
    label: "Julia",
    extensions: [".jl"],
    code: true,
    load: () => import("monaco-editor/languages/definitions/julia/julia"),
  },
  {
    id: "yaml",
    label: "YAML",
    extensions: [".yaml", ".yml"],
    code: true,
    load: () => import("monaco-editor/languages/definitions/yaml/yaml"),
  },
  {
    // TOML reads as an INI file does: sections, keys, values and comments.
    id: "ini",
    label: "TOML, INI",
    extensions: [".toml", ".ini", ".cfg", ".conf"],
    code: true,
    load: () => import("monaco-editor/languages/definitions/ini/ini"),
  },
  {
    id: "shell",
    label: "Shell",
    extensions: [".sh", ".bash", ".zsh", ".slurm", ".sbatch", ".pbs"],
    code: true,
    load: () => import("monaco-editor/languages/definitions/shell/shell"),
  },
  {
    id: "sql",
    label: "SQL",
    extensions: [".sql"],
    code: true,
    load: () => import("monaco-editor/languages/definitions/sql/sql"),
  },
  {
    id: "cpp",
    label: "C, C++",
    extensions: [".c", ".h", ".cpp", ".hpp", ".cc", ".cxx"],
    code: true,
    load: () => import("monaco-editor/languages/definitions/cpp/cpp"),
  },
  {
    id: "xml",
    label: "XML",
    extensions: [".xml", ".svg", ".xsd", ".vtu"],
    code: true,
    load: () => import("monaco-editor/languages/definitions/xml/xml"),
  },
  {
    id: "html",
    label: "HTML",
    extensions: [".html", ".htm"],
    code: true,
    load: () => import("monaco-editor/languages/definitions/html/html"),
  },
  {
    id: "css",
    label: "CSS",
    extensions: [".css"],
    code: true,
    load: () => import("monaco-editor/languages/definitions/css/css"),
  },
  {
    id: "javascript",
    label: "JavaScript",
    extensions: [".js", ".mjs", ".cjs"],
    code: true,
    load: () => import("monaco-editor/languages/definitions/javascript/javascript"),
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
