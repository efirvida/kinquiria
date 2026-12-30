/** The words that LaTeX prints, for a title in a list: how the letters are written, and never a parser of TeX. */

const ACCENTS: Readonly<Record<string, string>> = {
  '"': "\u0308",
  "'": "\u0301",
  "`": "\u0300",
  "^": "\u0302",
  "~": "\u0303",
  "=": "\u0304",
  ".": "\u0307",
  c: "\u0327",
  H: "\u030b",
  k: "\u0328",
  r: "\u030a",
  u: "\u0306",
  v: "\u030c",
};
const LETTERS: Readonly<Record<string, string>> = {
  aa: "å",
  AA: "Å",
  ae: "æ",
  AE: "Æ",
  l: "ł",
  L: "Ł",
  o: "ø",
  O: "Ø",
  oe: "œ",
  OE: "Œ",
  ss: "ß",
  i: "ı",
  j: "ȷ",
};
const LETTER = String.raw`(?:\\[ij](?![A-Za-z])\s*|[A-Za-z])`;
/** `\'a`, `\'{a}`, `\' a`, `\'\i`, `\c c`, `\c{c}`, each of them alone or in braces of its own. */
const ACCENTED = String.raw`\\(?:(["'\`^~=.])|([cHkruv])(?=[\s{\\]))\s*(?:\{\s*(${LETTER})\s*\}|(${LETTER}))`;
const IN_BRACES = new RegExp(String.raw`\{\s*${ACCENTED}\s*\}`, "g");
const BARE = new RegExp(ACCENTED, "g");
const NAMED = new RegExp(
  String.raw`\{\\(${Object.keys(LETTERS).join("|")})\s*\}|\\(${Object.keys(LETTERS).join("|")})(?:\{\}|(?![A-Za-z])\s?)`,
  "g",
);

/** The letters with an accent, and those of other alphabets of Latin, as they are printed. Any other command stays as written. */
export function latexLetters(raw: string): string {
  if (!raw.includes("\\")) return raw;
  const accented = (
    _all: string,
    sign: string | undefined,
    command: string | undefined,
    braced: string | undefined,
    bare: string | undefined,
  ): string => {
    // An accent takes the place of the dot of an i.
    const letter = (braced ?? bare ?? "").replace(/^\\([ij])\s*$/, "$1");
    return (letter + ACCENTS[sign ?? command ?? ""]).normalize("NFC");
  };
  return raw
    .replace(IN_BRACES, accented)
    .replace(BARE, accented)
    .replace(NAMED, (_all, braced: string | undefined, bare: string | undefined) => {
      return LETTERS[braced ?? bare ?? ""] ?? "";
    });
}

const GREEK =
  "alpha:α beta:β gamma:γ delta:δ epsilon:ϵ varepsilon:ε zeta:ζ eta:η theta:θ vartheta:ϑ iota:ι kappa:κ lambda:λ mu:μ nu:ν xi:ξ pi:π rho:ρ sigma:σ tau:τ upsilon:υ phi:ϕ varphi:φ chi:χ psi:ψ omega:ω Gamma:Γ Delta:Δ Theta:Θ Lambda:Λ Xi:Ξ Pi:Π Sigma:Σ Upsilon:Υ Phi:Φ Psi:Ψ Omega:Ω times:× cdot:· pm:± leq:≤ le:≤ geq:≥ ge:≥ neq:≠ approx:≈ sim:∼ infty:∞ to:→ rightarrow:→ leftarrow:← circ:° degree:° ldots:… dots:… textendash:– textemdash:— TeX:TeX LaTeX:LaTeX";
const SYMBOLS: ReadonlyMap<string, string> = new Map(
  GREEK.split(" ").map((pair) => pair.split(":") as [string, string]),
);

/** A title as a reader sees it: letters, symbols and words, with no commands. */
export function readableLatex(raw: string): string {
  let text = latexLetters(raw)
    .replace(/\\(?:label|index|footnote|thanks|cite[a-z]*)\*?\s*(?:\[[^\]]*\])*\s*\{[^{}]*\}/gi, "")
    .replace(/\\texorpdfstring\s*\{(?:[^{}]|\{[^{}]*\})*\}\s*(?=\{)/g, "")
    .replace(/\\\\(?:\[[^\]]*\])?|\\(?:newline|linebreak|quad|qquad)(?![A-Za-z])|\\[,;: ]|~/g, " ")
    .replace(/\\([A-Za-z]+)(?![A-Za-z])\s?/g, (all, name: string) => SYMBOLS.get(name) ?? all)
    .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "$1/$2")
    .replace(/\\\|/g, "‖")
    .replace(/\\[()[\]]/g, "")
    .replace(/(?<!\\)\$/g, "");
  // What is left is how the words look: a command goes, and its words stay.
  text = text
    .replace(/\\[A-Za-z]+\*?\s*(?:\[[^\]]*\])?/g, "")
    .replace(/(?<!\\)[{}]/g, "")
    .replace(/\\([%&#_$^{}])/g, "$1");
  return text.replace(/\s+/g, " ").trim();
}
