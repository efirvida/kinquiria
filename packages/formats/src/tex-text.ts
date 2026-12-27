/**
 * What TeX acts on in text, each as the text that prints it. Beyond the ten special characters: `[` `]` and `*` are
 * wrapped because, first in a table cell after a row's `\\`, they are read as its optional argument or its starred
 * form; `--`, `---`, `''` and a backtick are ligatures; and `"` `<` `>` `|` have other glyphs in the default font encoding.
 */
const ESCAPES: Readonly<Record<string, string>> = {
  "\\": "\\textbackslash{}",
  "^": "\\textasciicircum{}",
  "~": "\\textasciitilde{}",
  "[": "{[}",
  "]": "{]}",
  "*": "{*}",
  "-": "-{}",
  "'": "'{}",
  "`": "\\textasciigrave{}",
  // OT1, the default encoding, has no \textquotedbl, and its own glyph at the quote's code is a closing quote.
  '"': "\\texttt{\\char34}",
  "<": "\\textless{}",
  ">": "\\textgreater{}",
  "|": "\\textbar{}",
  // A minus sign, as a table of numbers may have it: pdfLaTeX stops at the character.
  "−": "\\ensuremath{-}",
};
const ACTIVE = /[\\{}$&#^_%~[\]*`"<>|−]|-(?=-)|'(?=')/g;

/** The text as TeX prints it: the special characters escaped, line breaks and control characters as one space. */
export function texEscape(text: string): string {
  return text
    .replace(/\p{Cc}+/gu, " ")
    .replace(ACTIVE, (c) => ESCAPES[c] ?? `\\${c}`)
    .trim();
}
