import type { languages } from "monaco-editor/editor/editor.api";

/** The references of a manuscript: the kind of an entry, its key, the names of its fields and their values. */
export const conf: languages.LanguageConfiguration = {
  brackets: [
    ["{", "}"],
    ["(", ")"],
  ],
  autoClosingPairs: [
    { open: "{", close: "}" },
    { open: '"', close: '"' },
  ],
  surroundingPairs: [
    { open: "{", close: "}" },
    { open: '"', close: '"' },
  ],
};

export const language: languages.IMonarchLanguage = {
  defaultToken: "",
  ignoreCase: true,
  tokenizer: {
    root: [
      // Monarch reads "@name" in a pattern as a part of the grammar, hence the brackets.
      [/[@]comment\b.*$/, "comment"],
      [/(@[a-z]+)(\s*[{(]\s*)([^\s,{}()="]+)(\s*,)/, ["keyword", "", "type", ""]],
      [/@[a-z]+/, "keyword"],
      [/[a-z][\w-]*(?=\s*=)/, "attribute.name"],
      [/=\s*\{/, "string", "@braces"],
      [/"/, "string", "@quotes"],
      [/\b\d+\b/, "number"],
      [/%.*$/, "comment"],
    ],
    braces: [
      [/\\[a-z]+|\\./, "keyword"],
      [/\{/, "string", "@braces"],
      [/\}/, "string", "@pop"],
      [/[^{}\\]+/, "string"],
    ],
    quotes: [
      [/\\[a-z]+|\\./, "keyword"],
      [/"/, "string", "@pop"],
      [/[^"\\]+/, "string"],
    ],
  },
};
