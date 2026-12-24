/**
 * The LaTeX of an equation of a PDF, read from its printed signs and where they stand (ADR-0004, "Equations"). Pure: no
 * model, and nothing is guessed. What it does not understand (a matrix, several lines, a sign the font does not name)
 * makes it answer why instead of a formula that looks right and is not.
 *
 * Coordinates are in points with y going down, as the reader has them.
 */

/** Signs that were printed together, in one font and on one line. */
export interface PrintedText {
  readonly text: string;
  readonly x: number;
  /** The line the signs stand on. */
  readonly y: number;
  readonly width: number;
  readonly size: number;
  /** The name of the font in the file, when it says one. */
  readonly font?: string | undefined;
  /** The place of the sign in its font, for one sign: many files say this right and the character wrong. */
  readonly code?: number | undefined;
}
/** A line drawn on the page: the bar of a fraction, the roof of a root. */
export interface PrintedRule {
  readonly x: number;
  readonly y: number;
  readonly width: number;
}
export type MathReading =
  | { readonly latex: string; readonly label?: string }
  | { readonly unread: "empty" | "sign" | "lines" | "cut"; readonly sign?: string };

class Unread extends Error {
  readonly why: "empty" | "sign" | "lines" | "cut";
  readonly sign: string | undefined;
  constructor(why: "empty" | "sign" | "lines" | "cut", sign?: string) {
    super(why);
    this.why = why;
    this.sign = sign;
  }
}

type Style = "italic" | "upright" | "bold" | "script" | "double" | "sign";
/** One part of a formula with its place. `open` is still a letter, which its neighbours may join: a word, a number. */
interface Atom {
  readonly latex: string;
  readonly x: number;
  readonly right: number;
  readonly y: number;
  readonly size: number;
  readonly style: Style;
  readonly role: "plain" | "letter" | "digit" | "limits" | "accent" | "root" | "fence" | "not";
}

const GREEK = [
  "alpha beta gamma delta varepsilon zeta eta theta iota kappa lambda mu nu xi o pi rho varsigma sigma tau upsilon varphi chi psi omega",
  "A B \\Gamma \\Delta E Z H \\Theta I K \\Lambda M N \\Xi O \\Pi P \\Sigma T \\Upsilon \\Phi X \\Psi \\Omega",
].map((all) => all.split(" "));
/** Capitals from U+0391; U+03A2 is no letter, and sigma is after it. */
const greekOf = (code: number): string | undefined => {
  if (code >= 0x3b1 && code <= 0x3c9) {
    const name = GREEK[0]?.[code - 0x3b1];
    return name === "o" ? "o" : `\\${name}`;
  }
  if (code >= 0x391 && code <= 0x3a9 && code !== 0x3a2)
    return GREEK[1]?.[code - 0x391 - (code > 0x3a2 ? 1 : 0)];
  return undefined;
};

/** What a sign is in LaTeX, by its character. */
const SIGNS: Readonly<Record<string, string>> = {
  ϵ: "\\epsilon",
  ϑ: "\\vartheta",
  ϕ: "\\phi",
  ϱ: "\\varrho",
  ϖ: "\\varpi",
  ϰ: "\\varkappa",
  "−": "-",
  "–": "-",
  "±": "\\pm",
  "∓": "\\mp",
  "×": "\\times",
  "÷": "\\div",
  "·": "\\cdot",
  "⋅": "\\cdot",
  "∗": "*",
  "∘": "\\circ",
  "•": "\\bullet",
  "⊕": "\\oplus",
  "⊗": "\\otimes",
  "⊙": "\\odot",
  "∧": "\\wedge",
  "∨": "\\vee",
  "∩": "\\cap",
  "∪": "\\cup",
  "≤": "\\le",
  "≥": "\\ge",
  "≪": "\\ll",
  "≫": "\\gg",
  "≠": "\\ne",
  "≈": "\\approx",
  "∼": "\\sim",
  "≃": "\\simeq",
  "≅": "\\cong",
  "≡": "\\equiv",
  "∝": "\\propto",
  "≺": "\\prec",
  "≻": "\\succ",
  "∈": "\\in",
  "∉": "\\notin",
  "∋": "\\ni",
  "⊂": "\\subset",
  "⊃": "\\supset",
  "⊆": "\\subseteq",
  "⊇": "\\supseteq",
  "∀": "\\forall",
  "∃": "\\exists",
  "¬": "\\neg",
  "∅": "\\emptyset",
  "∞": "\\infty",
  "∂": "\\partial",
  "∇": "\\nabla",
  "→": "\\to",
  "←": "\\leftarrow",
  "↔": "\\leftrightarrow",
  "⇒": "\\Rightarrow",
  "⇐": "\\Leftarrow",
  "⇔": "\\Leftrightarrow",
  "↦": "\\mapsto",
  "↑": "\\uparrow",
  "↓": "\\downarrow",
  "⟨": "\\langle",
  "⟩": "\\rangle",
  "〈": "\\langle",
  "〉": "\\rangle",
  "‖": "\\|",
  "∥": "\\|",
  "⊥": "\\perp",
  "∣": "|",
  "|": "|",
  "⟶": "\\longrightarrow",
  "∶": ":",
  // The sign of the unit, which some fonts give for the letter.
  "\u2126": "\\Omega",
  ℏ: "\\hbar",
  ℓ: "\\ell",
  ℜ: "\\Re",
  ℑ: "\\Im",
  ℵ: "\\aleph",
  "′": "'",
  "°": "^{\\circ}",
  "…": "\\ldots",
  "⋯": "\\cdots",
  "⋮": "\\vdots",
  "⋱": "\\ddots",
  "†": "\\dagger",
  "‡": "\\ddagger",
  "△": "\\triangle",
  µ: "\\mu",
  "∆": "\\Delta",
  "{": "\\{",
  "}": "\\}",
  "%": "\\%",
  "&": "\\&",
  "#": "\\#",
  $: "\\$",
  _: "\\_",
  "∕": "/",
  "⁄": "/",
  "⌊": "\\lfloor",
  "⌋": "\\rfloor",
  "⌈": "\\lceil",
  "⌉": "\\rceil",
};
const PLAIN = /^[\d+=<>()[\]/!?,.;:*'-]$/;
const OPERATORS: Readonly<Record<string, string>> = {
  "∑": "\\sum",
  "∏": "\\prod",
  "∐": "\\coprod",
  "⋃": "\\bigcup",
  "⋂": "\\bigcap",
  "⨁": "\\bigoplus",
  "⨂": "\\bigotimes",
  "∫": "\\int",
  "∬": "\\iint",
  "∭": "\\iiint",
  "∮": "\\oint",
};
const ACCENTS: Readonly<Record<string, string>> = {
  "¯": "bar",
  ˉ: "bar",
  ˆ: "hat",
  "^": "hat",
  "˜": "tilde",
  "~": "tilde",
  "˙": "dot",
  "¨": "ddot",
  "⃗": "vec",
  ˇ: "check",
  "˘": "breve",
  // The same, as Unicode puts them on the letter before.
  "\u0302": "hat",
  "\u0303": "tilde",
  "\u0304": "bar",
  "\u0305": "bar",
  "\u0306": "breve",
  "\u0307": "dot",
  "\u0308": "ddot",
  "\u030c": "check",
};
/** Pieces that a bracket of several lines is made of. */
const PIECES = /[\u239b-\u23b3\uf8e6-\uf8fe]/;
/** The big signs of TeX's extension font, by their place in it: files give that place and no character. */
const BIG: Readonly<Record<string, string>> = {
  X: "∑",
  P: "∑",
  Y: "∏",
  Q: "∏",
  Z: "∫",
  R: "∫",
  H: "∮",
  I: "∮",
  S: "⋃",
  "[": "⋃",
  T: "⋂",
  "\\": "⋂",
  L: "⨁",
  M: "⨁",
  N: "⨂",
  O: "⨂",
  p: "√",
  q: "√",
  r: "√",
  s: "√",
  b: "ˆ",
  c: "ˆ",
  d: "ˆ",
  e: "˜",
  f: "˜",
  g: "˜",
};
const BIG_FENCES: Readonly<Record<string, readonly number[]>> = {
  "\\lfloor": [0x04, 0x16, 0x24, 0x6a],
  "\\rfloor": [0x05, 0x17, 0x25, 0x6b],
  "\\lceil": [0x06, 0x18, 0x26, 0x6c],
  "\\rceil": [0x07, 0x19, 0x27, 0x6d],
  "(": [0x00, 0x10, 0x12, 0x20, 0xa1, 0xb3, 0xb5, 0xc3],
  ")": [0x01, 0x11, 0x13, 0x21, 0xa2, 0xb4, 0xb6, 0xc4],
  "[": [0x02, 0x14, 0x22, 0x68, 0xa3, 0xb7, 0xc5],
  "]": [0x03, 0x15, 0x23, 0x69, 0xa4, 0xb8, 0xc6],
  "\\{": [0x08, 0x1a, 0x28, 0x6e, 0xa9, 0xbd],
  "\\}": [0x09, 0x1b, 0x29, 0x6f, 0xaa, 0xbe],
  "\\langle": [0x0a, 0x1c, 0x2a, 0x44, 0xad, 0xbf],
  "\\rangle": [0x0b, 0x1d, 0x2b, 0x45, 0xae, 0xc0],
  "|": [0x0c],
  "/": [0x0e, 0x1e, 0x2e],
};
const FENCES = new Map(
  Object.entries(BIG_FENCES).flatMap(([latex, codes]) =>
    codes.map((code) => [code, latex] as const),
  ),
);
/** TeX's fonts of letters and of signs have a place of their own for these; some files give the place and no character. */
const LETTER_PLACES =
  "\\Gamma \\Delta \\Theta \\Lambda \\Xi \\Pi \\Sigma \\Upsilon \\Phi \\Psi \\Omega \\alpha \\beta \\gamma \\delta \\epsilon \\zeta \\eta \\theta \\iota \\kappa \\lambda \\mu \\nu \\xi \\pi \\rho \\sigma \\tau \\upsilon \\phi \\chi".split(
    " ",
  );
const SIGN_PLACES =
  "- \\cdot \\times * \\div \\diamond \\pm \\mp \\oplus \\ominus \\otimes \\oslash \\odot \\bigcirc \\circ \\bullet \\asymp \\equiv \\subseteq \\supseteq \\le \\ge \\preceq \\succeq \\sim \\approx \\subset \\supset \\ll \\gg \\prec \\succ".split(
    " ",
  );
function placeOf(font: string, char: string, own: number | undefined): string | undefined {
  const code = char.codePointAt(0) ?? 0;
  if (/^(CMMI|MTMI|LMMathItalic)/i.test(font)) {
    // The two letters phi change places between files: the font knows which is which.
    if (/[φϕ]/.test(char) && own === 0x1e) return "\\phi";
    if (/[φϕ]/.test(char) && own === 0x27) return "\\varphi";
    // MathTime has its capital omega at the end of the font.
    return code === 0x7f ? "\\Omega" : LETTER_PLACES[code];
  }
  if (/^(CMSY|MTSY|LMMathSymbols)/i.test(font)) return SIGN_PLACES[code];
  if (/^(CMR|CMBX|LMRoman)/i.test(font) && code <= 0x0a) return LETTER_PLACES[code];
  return undefined;
}

/** What stands between two sides, with its own space around it. */
const RELATION =
  /^(?:=|<|>|\+|-|\\(?:le|ge|ll|gg|ne|approx|sim|simeq|cong|equiv|propto|to|times|cdot|pm|mp|Rightarrow|Leftrightarrow))$/;
const OPENS = new Set(["(", "[", "\\{", "\\langle", "\\lfloor", "\\lceil"]);
const CLOSES = new Set([")", "]", "\\}", "\\rangle", "\\rfloor", "\\rceil"]);
const NAMED = new Set(
  "arccos arcsin arctan arg cos cosh cot coth csc deg det dim exp gcd inf ker lg lim liminf limsup ln log max min Pr sec sin sinh sup tan tanh".split(
    " ",
  ),
);
const STYLE_COMMAND: Partial<Record<Style, string>> = {
  upright: "\\mathrm",
  bold: "\\mathbf",
  script: "\\mathcal",
  double: "\\mathbb",
};

function styleOf(font: string, char: string): Style {
  if (/CMEX|MathExt/i.test(font)) return "sign";
  if (/MSBM|Blackboard|DoubleStruck/i.test(font)) return "double";
  if (/CMSY|Euler?Script|rsfs|MathCal/i.test(font)) return /[A-Z]/.test(char) ? "script" : "sign";
  if (/CMBX|Bold|\bBd\b|CMMIB|-B(old)?(It)?$/i.test(font)) return "bold";
  if (/CMMI|Italic|Ital\b|Oblique|MathMI|-It$|Mt?MI/i.test(font)) return "italic";
  return "upright";
}

/** The italic h, which Unicode has apart from its alphabet. */
const H = { char: "h", style: "italic" } as const;
/** One letter for each letter of the mathematical alphabets of Unicode, with the style they stand for. */
function plainLetter(char: string): { char: string; style: Style } | undefined {
  const code = char.codePointAt(0) ?? 0;
  if (code < 0x1d400 || code > 0x1d7ff) return undefined;
  // Six letters have a second form at the end of each Greek alphabet, which NFKC does not tell from the first.
  const second = code >= 0x1d6a8 && code < 0x1d7ca ? ((code - 0x1d6a8) % 58) - 52 : -1;
  const plain = "ϵϑϰϕϱϖ"[second] ?? char.normalize("NFKC");
  if (code < 0x1d434) return { char: plain, style: "bold" };
  if (code < 0x1d49c) return { char: plain, style: code < 0x1d468 ? "italic" : "bold" };
  if (code < 0x1d504) return { char: plain, style: "script" };
  if (code >= 0x1d538 && code < 0x1d56c) return { char: plain, style: "double" };
  if (code >= 0x1d6e2 && code < 0x1d71c) return { char: plain, style: "italic" };
  if ((code >= 0x1d6a8 && code < 0x1d7ca) || (code >= 0x1d7ce && code < 0x1d7d8))
    return { char: plain, style: "bold" };
  return { char: plain, style: "upright" };
}

function atomsOf(printed: PrintedText): Atom[] {
  const chars = [...printed.text];
  const font = printed.font?.replace(/^[A-Z]{6}\+/, "") ?? "";
  // The extension font has a "(" that is its place 0x28, a brace, and a "(" that is one.
  const big =
    /CMEX/i.test(font) &&
    (printed.code === undefined || printed.code === printed.text.codePointAt(0));
  const each = printed.width / Math.max(1, chars.length);
  return chars.flatMap((given, at): Atom[] => {
    if (given.trim() === "" && !(big && given !== " ")) return [];
    const place = {
      x: printed.x + at * each,
      right: printed.x + (at + 1) * each,
      y: printed.y,
      size: printed.size,
    };
    if (big) {
      const fence = FENCES.get(given.codePointAt(0) ?? -1);
      if (fence !== undefined) return [{ ...place, latex: fence, style: "sign", role: "fence" }];
    }
    const placed = placeOf(font, given, printed.code);
    if (placed !== undefined) return [{ ...place, latex: placed, style: "sign", role: "plain" }];
    const named = big ? BIG[given] : undefined;
    if (PIECES.test(given)) throw new Unread("lines");
    const letter = given === "ℎ" ? H : plainLetter(given);
    const char = named ?? letter?.char ?? given;
    const style = named !== undefined ? "sign" : (letter?.style ?? styleOf(font, char));
    const operator = OPERATORS[char];
    if (operator !== undefined)
      return [{ ...place, latex: operator, style: "sign", role: "limits" }];
    if (char === "√") return [{ ...place, latex: "\\sqrt", style, role: "root" }];
    const accent = ACCENTS[char];
    if (accent !== undefined) return [{ ...place, latex: `\\${accent}`, style, role: "accent" }];
    if (char === "\u0338") return [{ ...place, latex: "\\not", style, role: "not" }];
    if (/^\d$/.test(char))
      return [{ ...place, latex: char, style: style === "bold" ? "bold" : "sign", role: "digit" }];
    if (/^[A-Za-z]$/.test(char)) return [{ ...place, latex: char, style, role: "letter" }];
    const greek = greekOf(char.codePointAt(0) ?? 0);
    if (greek !== undefined) return [{ ...place, latex: greek, style: "sign", role: "plain" }];
    const sign =
      SIGNS[char] ?? SIGNS[char.normalize("NFC")] ?? (PLAIN.test(char) ? char : undefined);
    if (sign === undefined) throw new Unread("sign", char);
    const fence = OPENS.has(sign) || CLOSES.has(sign);
    return [{ ...place, latex: sign, style: "sign", role: fence ? "fence" : "plain" }];
  });
}

const middle = (atom: Pick<Atom, "x" | "right">) => (atom.x + atom.right) / 2;
const within = (atom: Pick<Atom, "x" | "right">, from: number, to: number) =>
  middle(atom) > from - 0.5 && middle(atom) < to + 0.5;
const group = (latex: string) => `{${latex}}`;

/** Two pieces of LaTeX side by side: a command and a letter after it need a space between. */
const joined = (parts: readonly string[]) =>
  parts.reduce(
    (all, part) =>
      /\\[A-Za-z]+$/.test(all) && /^[A-Za-z]/.test(part) ? `${all} ${part}` : all + part,
    "",
  );

/** The signs next to a bar, over or under it, up to the first empty stretch: what is on another line is not of it. */
function nextToBar(atoms: readonly Atom[], rule: PrintedRule, over: boolean): Atom[] {
  const near = atoms
    .filter(
      (atom) =>
        within(atom, rule.x, rule.x + rule.width) && (over ? atom.y < rule.y : atom.y > rule.y),
    )
    .sort((a, b) => (over ? b.y - a.y : a.y - b.y));
  const taken: Atom[] = [];
  let edge = rule.y;
  for (const atom of near) {
    // From the bar to the line of what is under it there is the height of the letters.
    if (Math.abs(atom.y - edge) > atom.size * (taken.length === 0 ? 2.2 : 1.6)) break;
    taken.push(atom);
    edge = over ? Math.min(edge, atom.y) : Math.max(edge, atom.y);
  }
  return taken;
}

/** A row of signs, some of them small and over or under the line, as LaTeX. */
function row(atoms: readonly Atom[], rules: readonly PrintedRule[]): string {
  if (atoms.length === 0) throw new Unread("empty");
  let rest = [...atoms];
  let bars = [...rules].sort((a, b) => b.width - a.width);
  const made: Atom[] = [];
  /** What is inside a part of it, with the lines that are its own: those of a numerator are over the bar. */
  const inner = (
    part: readonly Atom[],
    from = Number.NEGATIVE_INFINITY,
    to = Number.POSITIVE_INFINITY,
  ) => {
    const left = Math.min(...part.map(({ x }) => x)) - 2;
    const right = Math.max(...part.map((atom) => atom.right)) + 2;
    const top = Math.min(...part.map(({ y, size }) => y - size * 1.2));
    const foot = Math.max(...part.map(({ y, size }) => y + size * 0.8));
    const own = bars.filter(
      (bar) =>
        bar.x >= left &&
        bar.x + bar.width <= right &&
        bar.y >= Math.max(top, from) &&
        bar.y <= Math.min(foot, to),
    );
    bars = bars.filter((bar) => !own.includes(bar));
    return row(part, own);
  };

  for (const bar of [...bars]) {
    if (!bars.includes(bar)) continue;
    const end = bar.x + bar.width;
    const root = rest.find(
      (atom) =>
        atom.role === "root" &&
        Math.abs(atom.right - bar.x) < 1.5 &&
        Math.abs(atom.y - bar.y) < atom.size,
    );
    bars = bars.filter((one) => one !== bar);
    if (root !== undefined) {
      const under = rest.filter(
        (atom) =>
          atom !== root &&
          within(atom, bar.x, end) &&
          atom.y > bar.y &&
          atom.y < bar.y + root.size * 3.5,
      );
      const degree = rest.filter(
        (atom) =>
          atom.size < root.size * 0.8 &&
          atom.right <= root.right - root.size * 0.2 &&
          atom.right > root.x - root.size * 0.3 &&
          Math.abs(atom.y - bar.y) < root.size * 1.2,
      );
      const line = lineOf(under);
      made.push({
        latex: `\\sqrt${degree.length === 0 ? "" : `[${inner(degree)}]`}${group(inner(under))}`,
        x: Math.min(root.x, ...degree.map(({ x }) => x)),
        right: end,
        y: line.y,
        size: line.size,
        style: "sign",
        role: "plain",
      });
      rest = rest.filter(
        (atom) => atom !== root && !under.includes(atom) && !degree.includes(atom),
      );
      rest.push(made.pop() as Atom);
      continue;
    }
    const over = nextToBar(rest, bar, true);
    const under = nextToBar(rest, bar, false);
    if (under.length === 0) continue;
    const size = Math.max(...under.map((atom) => atom.size));
    if (over.length === 0) {
      // A bar with nothing over it is the mean of what is under it, when it is near.
      const line = lineOf(under);
      if (line.y - bar.y > line.size * 1.1) continue;
      const covered = under.filter((atom) => Math.abs(atom.y - line.y) < line.size * 0.5);
      rest = rest.filter((atom) => !covered.includes(atom));
      const what = inner(covered);
      rest.push({
        latex: `${covered.length === 1 ? "\\bar" : "\\overline"}${group(what)}`,
        x: bar.x,
        right: end,
        y: line.y,
        size: line.size,
        style: "sign",
        role: "plain",
      });
      continue;
    }
    rest = rest.filter((atom) => !over.includes(atom) && !under.includes(atom));
    // The bar is at the height of a minus sign over the line the fraction stands on.
    const own = Math.max(size, ...over.map((atom) => atom.size));
    const around = rest.filter(
      (atom) =>
        atom.size > own * 1.2 && Math.abs(atom.y - bar.y - atom.size * 0.25) < atom.size * 0.15,
    );
    const full = Math.max(own, ...around.map((atom) => atom.size));
    rest.push({
      latex: `\\frac${group(inner(over, Number.NEGATIVE_INFINITY, bar.y))}${group(inner(under, bar.y))}`,
      x: bar.x,
      right: end,
      y: bar.y + full * 0.25,
      size: full,
      style: "sign",
      role: "plain",
    });
  }

  // What stands under the name of a limit or of a maximum.
  const line = lineOf(rest);
  const letters = rest
    .filter(
      (atom) =>
        atom.role === "letter" &&
        atom.style === "upright" &&
        atom.size > line.size * 0.85 &&
        Math.abs(atom.y - line.y) < line.size * 0.15,
    )
    .sort((a, b) => a.x - b.x);
  for (let from = 0; from < letters.length; ) {
    let to = from + 1;
    while (
      to < letters.length &&
      (letters[to] as Atom).x - (letters[to - 1] as Atom).right < line.size * 0.12
    )
      to++;
    const word = letters.slice(from, to);
    from = to;
    const name = word.map(({ latex }) => latex).join("");
    const [first, last] = [word[0] as Atom, word.at(-1) as Atom];
    if (!NAMED.has(name)) continue;
    const reach = (atom: Atom) =>
      atom.size < line.size * 0.85 &&
      atom.y > line.y + line.size * 0.4 &&
      atom.right > first.x - line.size &&
      atom.x < last.right + line.size;
    const under = rest.filter(reach);
    if (under.length === 0 || Math.min(...under.map(({ x }) => x)) >= last.right - 1) continue;
    rest = rest.filter((atom) => !word.includes(atom) && !under.includes(atom));
    rest.push({
      ...first,
      latex: `\\${name}_${group(inner(under))}`,
      x: Math.min(first.x, ...under.map(({ x }) => x)),
      right: Math.max(last.right, ...under.map((atom) => atom.right)),
      style: "sign",
      role: "plain",
    });
  }

  // What stands over and under a sum or a product.
  for (const operator of rest.filter(
    (atom) => atom.role === "limits" && !atom.latex.includes("int"),
  )) {
    const near = rest.filter(
      (atom) =>
        atom !== operator &&
        atom.role !== "limits" &&
        atom.size < operator.size * 0.85 &&
        atom.right > operator.x - operator.size * 0.6 &&
        atom.x < operator.right + operator.size * 0.6,
    );
    // The line of a big sign is at its top, and its height is more than that of the letters.
    const upper = near.filter((atom) => atom.y < operator.y + operator.size * 0.35);
    const lower = near.filter((atom) => atom.y > operator.y + operator.size * 1.2);
    const beside = (part: Atom[]) =>
      part.length > 0 && Math.min(...part.map(({ x }) => x)) >= operator.right - 0.5;
    if (beside(upper) || beside(lower)) continue;
    rest = rest.filter(
      (atom) => atom !== operator && !upper.includes(atom) && !lower.includes(atom),
    );
    rest.push({
      ...operator,
      latex: `${operator.latex}${lower.length === 0 ? "" : `_${group(inner(lower))}`}${upper.length === 0 ? "" : `^${group(inner(upper))}`}`,
      x: Math.min(operator.x, ...[...upper, ...lower].map(({ x }) => x)),
      right: Math.max(operator.right, ...[...upper, ...lower].map((atom) => atom.right)),
      role: "plain",
      y: Number.NaN,
    });
  }

  for (const slash of rest.filter((atom) => atom.role === "not")) {
    const struck = rest
      .filter((atom) => atom.role === "plain" && Math.abs(atom.x - slash.x) < slash.size * 0.6)
      .sort((a, b) => Math.abs(a.x - slash.x) - Math.abs(b.x - slash.x))[0];
    if (struck === undefined) throw new Unread("sign", "/");
    rest = rest.filter((atom) => atom !== slash && atom !== struck);
    rest.push({ ...struck, latex: struck.latex === "=" ? "\\ne" : `\\not${struck.latex}` });
  }
  for (const accent of rest.filter((atom) => atom.role === "accent")) {
    const under = rest
      .filter(
        (atom) =>
          atom !== accent &&
          atom.role !== "accent" &&
          atom.right > accent.x &&
          atom.x < accent.right + accent.size * 0.2,
      )
      .sort(
        (a, b) => Math.abs(middle(a) - middle(accent)) - Math.abs(middle(b) - middle(accent)),
      )[0];
    if (under === undefined) throw new Unread("sign", accent.latex.slice(1));
    rest = rest.filter((atom) => atom !== accent && atom !== under);
    rest.push({
      ...under,
      latex: `${accent.latex}${group(styled(under))}`,
      style: "sign",
      role: "plain",
    });
  }
  if (rest.some((atom) => atom.role === "root")) throw new Unread("sign", "√");
  return written(rest);
}

/** The line most of the largest signs stand on. */
function lineOf(atoms: readonly Atom[]): { y: number; size: number } {
  const set = atoms.filter((atom) => atom.style !== "sign" || atom.role !== "fence");
  const placed = (set.length === 0 ? atoms : set).filter(({ y }) => !Number.isNaN(y));
  if (placed.length === 0) return { y: Number.NaN, size: atoms[0]?.size ?? 0 };
  const size = Math.max(...placed.map((atom) => atom.size));
  const large = placed.filter((atom) => atom.size > size * 0.85 && atom.role !== "limits");
  const lines = (large.length === 0 ? placed : large).map(({ y }) => y).sort((a, b) => a - b);
  const best = lines
    .map((y) => ({ y, count: lines.filter((other) => Math.abs(other - y) < size * 0.12).length }))
    .sort((a, b) => b.count - a.count)[0];
  return { y: best?.y ?? 0, size };
}

const styled = (atom: Atom) => {
  const command =
    atom.role === "letter" || atom.role === "digit" ? STYLE_COMMAND[atom.style] : undefined;
  return command === undefined ? atom.latex : `${command}${group(atom.latex)}`;
};

function written(atoms: readonly Atom[]): string {
  const { y, size } = lineOf(atoms);
  const sorted = [...atoms].sort((a, b) => a.x - b.x);
  const full = (atom: Atom) => atom.size > size * 0.85;
  /** A tall sign hangs from its line instead of standing on it, and a sum with its limits has its own. */
  const free = (atom: Atom) =>
    Number.isNaN(atom.y) ||
    (full(atom) && (atom.role === "limits" || (atom.role === "fence" && atom.y < y - size * 0.4)));
  const onLine = (atom: Atom) =>
    free(atom) || Math.abs(atom.y - y) < size * (full(atom) ? 0.15 : 0.03);
  const out: string[] = [];
  const word: Atom[] = [];
  let end = Number.POSITIVE_INFINITY;
  const close = () => {
    const [first] = word;
    if (first === undefined) return;
    const text = word.map(({ latex }) => latex).join("");
    word.length = 0;
    if (first.role === "digit" && first.style !== "bold") out.push(text);
    else if (first.style === "italic") out.push([...text].join(""));
    else if (first.style === "upright" && NAMED.has(text)) out.push(`\\${text}`);
    else out.push(`${STYLE_COMMAND[first.style] ?? "\\mathrm"}${group(text)}`);
  };
  for (let at = 0; at < sorted.length; ) {
    const atom = sorted[at] as Atom;
    if (onLine(atom)) {
      const last = word.at(-1);
      const joins =
        last !== undefined &&
        (atom.role === "letter" || atom.role === "digit") &&
        last.role === atom.role &&
        last.style === atom.style &&
        atom.x - last.right < size * 0.12;
      if (!joins) close();
      // A wide space parts two formulas, or the members of a list.
      if (
        atom.x - end > size * 0.9 &&
        !RELATION.test(atom.latex) &&
        !RELATION.test(out.at(-1) ?? "")
      )
        out.push("\\quad");
      end = Math.max(end === Number.POSITIVE_INFINITY ? atom.right : end, atom.right);
      if (atom.role === "letter" || atom.role === "digit") word.push(atom);
      else out.push(atom.latex);
      at += 1;
      continue;
    }
    // Something at another height: the scripts of what is before it.
    const scripts: Atom[] = [];
    while (at < sorted.length && !onLine(sorted[at] as Atom)) scripts.push(sorted[at++] as Atom);
    close();
    if (scripts.some(full)) throw new Unread("lines");
    end = Math.max(end, ...scripts.map(({ right }) => right));
    const upper = scripts.filter((one) => one.y < y);
    const lower = scripts.filter((one) => one.y > y);
    // A small sign with nothing before it: what it belongs to was left out of the box.
    if (out.length === 0) throw new Unread("cut");
    // Nothing has scripts of its own after an equals sign: these are of what comes next, a limit that is set in.
    if (RELATION.test(out.at(-1) ?? "")) throw new Unread("lines");
    const primes = upper.length > 0 && upper.every(({ latex }) => latex === "'");
    if (lower.length > 0) out.push(`_${group(row(lower, []))}`);
    if (primes) out.push("'".repeat(upper.length));
    else if (upper.length > 0) out.push(`^${group(row(upper, []))}`);
  }
  close();
  return fenced(joined(out), sorted);
}

/** Tall signs around something tall grow with it: `\left( … \right)`, when each has its pair. */
function fenced(latex: string, _atoms: readonly Atom[]): string {
  if (!/\\frac|\\sum|\\prod|\\int|\\sqrt/.test(latex)) return latex;
  const tokens = latex.match(/\\[A-Za-z]+|\\.|./gs) ?? [];
  const opened: number[] = [];
  const pairs: [number, number][] = [];
  tokens.forEach((token, at) => {
    if (OPENS.has(token)) opened.push(at);
    if (CLOSES.has(token)) {
      const from = opened.pop();
      if (from !== undefined) pairs.push([from, at]);
    }
  });
  for (const [from, to] of pairs) {
    const held = tokens.slice(from + 1, to);
    let depth = 0;
    const even = held.every((token) => {
      if (token === "{") depth++;
      if (token === "}") depth--;
      return depth >= 0;
    });
    if (!even || depth !== 0 || !/\\frac|\\sum|\\prod|\\int/.test(held.join(""))) continue;
    tokens[from] = `\\left${tokens[from]}`;
    tokens[to] = `\\right${tokens[to]}`;
  }
  return tokens.join("");
}

/** The number an equation has at the right of its line, apart from it: "(3)", "(2.14a)". */
function withoutLabel(printed: readonly PrintedText[]): {
  rest: readonly PrintedText[];
  label?: string;
} {
  const sorted = [...printed].filter(({ text }) => text.trim() !== "").sort((a, b) => a.x - b.x);
  for (let from = sorted.length - 1; from > 0; from--) {
    const tail = sorted.slice(from);
    const said = tail
      .map(({ text }) => text)
      .join("")
      .replace(/\s+/g, "");
    if (said.length > 10) break;
    const [first, before] = [tail[0] as PrintedText, sorted[from - 1] as PrintedText];
    if (
      /^\([A-Z]?\.?\d+(?:[.-]\d+)*[a-z]?\)$/.test(said) &&
      first.x - (before.x + before.width) > first.size * 1.5
    )
      return { rest: sorted.slice(0, from), label: said.slice(1, -1) };
  }
  return { rest: sorted };
}

/** The LaTeX of the signs inside a box that a person took as one equation. */
export function latexOfPrinted(
  printed: readonly PrintedText[],
  rules: readonly PrintedRule[],
): MathReading {
  try {
    const { rest, label } = withoutLabel(printed);
    const atoms = rest.flatMap(atomsOf);
    const latex = row(atoms, rules)
      .trim()
      .replace(/[,.;]$/, "");
    if (latex === "") return { unread: "empty" };
    // One side only: the other is on another line, or out of the box.
    if (/^(?:[=<>+]|\\(?:le|ge|approx|equiv|sim|propto)(?![A-Za-z]))|[=<>+-]$/.test(latex))
      return { unread: "cut" };
    return { latex, ...(label === undefined ? {} : { label }) };
  } catch (error) {
    if (!(error instanceof Unread)) throw error;
    return { unread: error.why, ...(error.sign === undefined ? {} : { sign: error.sign }) };
  }
}

/** Whether what was read is a formula, and not words or a name that a person marked: it has two sides, or a tall sign. */
export const isFormula = (latex: string): boolean =>
  /=|\\(?:frac|sum|prod|int|sqrt|le|ge|approx|equiv|propto|sim|to)(?![A-Za-z])/.test(latex) &&
  (latex.match(/\\mathrm\{[A-Za-z]{4,}\}/g) ?? []).length < 3;
