import type { languages } from "monaco-editor/editor/editor.api";

/** A name of Lean goes on over dots, primes and any letter of any alphabet. */
const NAME = /[^\s()[\]{}⟨⟩,:;"`~!@#$%^&*=+|\\<>/?·∀∃λ∑∏∫∈∉→←↔↦¬∧∨≤≥≠⊢-]+/;

export const conf: languages.LanguageConfiguration = {
  comments: { lineComment: "--", blockComment: ["/-", "-/"] },
  brackets: [
    ["(", ")"],
    ["[", "]"],
    ["{", "}"],
    ["⟨", "⟩"],
  ],
  autoClosingPairs: [
    { open: "(", close: ")" },
    { open: "[", close: "]" },
    { open: "{", close: "}" },
    { open: "⟨", close: "⟩" },
    { open: '"', close: '"', notIn: ["string", "comment"] },
  ],
  wordPattern: NAME,
  // What follows `:= by`, `where` or `do` is written further in.
  onEnterRules: [
    { beforeText: /(?::=|\bby|\bwhere|\bdo|=>)\s*$/, action: { indentAction: 1 as const } },
  ],
};

export const language: languages.IMonarchLanguage = {
  keywords: [
    ..."theorem lemma def abbrev example instance structure inductive class axiom opaque namespace section end".split(
      " ",
    ),
    ..."import open variable universe export extends deriving where with match if then else do let have show".split(
      " ",
    ),
    ..."suffices fun by from at in using private protected noncomputable partial unsafe mutual attribute".split(
      " ",
    ),
    ..."set_option macro syntax notation infix infixl infixr prefix postfix local scoped omit include for".split(
      " ",
    ),
    ..."return calc termination_by decreasing_by nonrec elab".split(" "),
  ],
  types: ["Type", "Prop", "Sort"],
  brackets: [
    { open: "(", close: ")", token: "delimiter.parenthesis" },
    { open: "[", close: "]", token: "delimiter.square" },
    { open: "{", close: "}", token: "delimiter.curly" },
    { open: "⟨", close: "⟩", token: "delimiter.angle" },
  ],
  tokenizer: {
    root: [
      [/--.*$/, "comment"],
      [/\/-/, "comment", "@comment"],
      [/"/, "string", "@string"],
      [/@\[/, "annotation", "@attribute"],
      [/#\w+/, "keyword"],
      [/\d[\d_]*(?:\.\d+)?/, "number"],
      [/\b(?:sorry|admit)\b/, "invalid"],
      [NAME, { cases: { "@keywords": "keyword", "@types": "type", "@default": "identifier" } }],
      [/[()[\]{}⟨⟩]/, "@brackets"],
    ],
    comment: [
      [/\/-/, "comment", "@push"],
      [/-\//, "comment", "@pop"],
      [/[^/-]+/, "comment"],
      [/./, "comment"],
    ],
    string: [
      [/[^\\"]+/, "string"],
      [/\\./, "string.escape"],
      [/"/, "string", "@pop"],
    ],
    attribute: [
      [/\]/, "annotation", "@pop"],
      [/[^\]]+/, "annotation"],
    ],
  },
};
