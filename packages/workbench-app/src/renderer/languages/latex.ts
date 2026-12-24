import type { languages } from "monaco-editor/editor/editor.api";

/**
 * LaTeX as a Monarch tokenizer: comments (`%`), commands (`\cite`, `\begin`), maths (`$…$`, `\[…\]`, `equation`),
 * the braces and brackets that hold arguments. It colours; it does not parse (the server's outline is the structure).
 */
export const latex: languages.IMonarchLanguage & { conf: languages.LanguageConfiguration } = {
  defaultToken: "",
  conf: {
    comments: { lineComment: "%" },
    brackets: [
      ["{", "}"],
      ["[", "]"],
      ["(", ")"],
    ],
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: "$", close: "$", notIn: ["math"] },
      { open: "`", close: "'" },
    ],
    surroundingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: "(", close: ")" },
      { open: "$", close: "$" },
    ],
  },
  tokenizer: {
    root: [
      [/%.*$/, "comment"],
      [
        /(\\begin)(\s*)(\{)((?:equation|align|gather|multline|eqnarray|displaymath|math)\*?)(\})/,
        [
          "keyword.control",
          "",
          "delimiter.bracket",
          "type.env",
          { token: "delimiter.bracket", next: "@environmentMath.$4" },
        ],
      ],
      [
        /(\\(?:begin|end))(\s*)(\{)([^{}]*)(\})/,
        ["keyword.control", "", "delimiter.bracket", "type.env", "delimiter.bracket"],
      ],
      [/\\(?:cite[a-zA-Z]*|ref|eqref|autoref|cref|label)(?=\s*[{[])/, "type.identifier"],
      [
        /\\(?:part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?(?=\s*[{[])/,
        "keyword.control",
      ],
      [/\\[a-zA-Z@]+\*?/, "keyword"],
      [/\\[^a-zA-Z@]/, "keyword"],
      [/\$\$/, { token: "string.math", next: "@displayMath" }],
      [/\$/, { token: "string.math", next: "@inlineMath" }],
      [/\\\[/, { token: "string.math", next: "@bracketMath" }],
      [/[{}[\]]/, "delimiter.bracket"],
      [/&/, "delimiter"],
    ],
    inlineMath: [
      [/\\\$/, "string.math"],
      [/\$/, { token: "string.math", next: "@pop" }],
      [/%.*$/, "comment"],
      [/\\[a-zA-Z@]+/, "keyword.math"],
      [/[^$\\%]+/, "string.math"],
      [/./, "string.math"],
    ],
    environmentMath: [
      [
        /(\\end)(\s*)(\{)([^{}]*)(\})/,
        [
          "keyword.control",
          "",
          "delimiter.bracket",
          "type.env",
          { token: "delimiter.bracket", next: "@pop" },
        ],
      ],
      [/%.*$/, "comment"],
      [/\\(?:label|tag|intertext|text)(?=\s*\{)/, { token: "keyword", next: "@argument" }],
      [/\\[a-zA-Z@]+/, "keyword.math"],
      [/[^\\%]+/, "string.math"],
      [/./, "string.math"],
    ],
    argument: [
      [
        /[{}]/,
        {
          cases: {
            "}": { token: "delimiter.bracket", next: "@pop" },
            "@default": "delimiter.bracket",
          },
        },
      ],
      [/[^{}]+/, ""],
    ],
    displayMath: [
      [/\$\$/, { token: "string.math", next: "@pop" }],
      [/%.*$/, "comment"],
      [/\\[a-zA-Z@]+/, "keyword.math"],
      [/[^$\\%]+/, "string.math"],
      [/./, "string.math"],
    ],
    bracketMath: [
      [/\\\]/, { token: "string.math", next: "@pop" }],
      [/%.*$/, "comment"],
      [/\\[a-zA-Z@]+/, "keyword.math"],
      [/[^\\%]+/, "string.math"],
      [/./, "string.math"],
    ],
  },
};
