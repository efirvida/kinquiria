/** A run of source text and the mockup's class for it (`k` keyword, `s` string, `n` number, `c` comment, `b` built-in, `f` definition). */
export interface Piece {
  text: string;
  cls?: string;
}

/** The pieces of each line, in order: what the read face draws beside a line number. An empty cell has one empty line. */
export function linesOf(pieces: readonly Piece[]): Piece[][] {
  const lines: Piece[][] = [[]];
  for (const piece of pieces) {
    const parts = piece.text.split("\n");
    parts.forEach((text, at) => {
      if (at > 0) lines.push([]);
      if (text !== "")
        lines[lines.length - 1]?.push(
          piece.cls === undefined ? { text } : { text, cls: piece.cls },
        );
    });
  }
  return lines;
}

/** What tells the words of one language from another's. Every expression is read at the start of what is left. */
interface Syntax {
  readonly keywords: ReadonlySet<string>;
  readonly builtins: ReadonlySet<string>;
  readonly comment: RegExp;
  /** A string's start; its first group is the quotes that end it. */
  readonly opening: RegExp;
  /** A string that ends on one line whatever is after it. */
  readonly ending: (quote: string) => boolean;
  /** A literal of its own form, drawn as a string. */
  readonly literal?: RegExp;
  readonly word: RegExp;
  /** The words a definition's name comes after. */
  readonly defines: ReadonlySet<string>;
  /** What comes before the name of a function that is called of something: `np.log10(`. */
  readonly member: string;
}

const words = (text: string): ReadonlySet<string> => new Set(text.split(" "));

const SYNTAXES: Readonly<Record<string, Syntax>> = {
  python: {
    keywords: words(
      "False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case",
    ),
    builtins: words(
      "abs all any bin bool bytes callable chr dict dir divmod enumerate eval filter float format frozenset getattr hasattr hash hex id input int isinstance issubclass iter len list map max min next object oct open ord pow print range repr reversed round set setattr slice sorted str sum super tuple type vars zip",
    ),
    comment: /^#[^\n]*/,
    opening: /^(?:[rRbBuUfF]{1,2})?('''|"""|'|")/,
    ending: (quote) => quote.length === 1,
    word: /^[A-Za-z_]\w*/,
    defines: words("def class"),
    member: ".",
  },
  r: {
    keywords: words(
      "if else repeat while function for in next break TRUE FALSE NULL Inf NaN NA NA_integer_ NA_real_ NA_character_",
    ),
    builtins: words(
      "abs apply as.character as.factor as.numeric c cat colnames cor data.frame exp factor head is.na lapply length library list lm log matrix max mean median min names ncol nrow paste paste0 plot predict print quantile range read.csv rep require return round sapply sd seq sort sprintf sqrt str sum summary table tail tapply unique var vector which",
    ),
    comment: /^#[^\n]*/,
    opening: /^('|"|`)/,
    ending: () => false,
    word: /^(?:[A-Za-z]|\.(?!\d))[\w.]*/,
    defines: words(""),
    member: ":$",
  },
  julia: {
    keywords: words(
      "abstract baremodule begin break catch const continue do else elseif end export false finally for function global if import in isa let local macro module mutable nothing primitive quote return struct true try type using where while",
    ),
    builtins: words(
      "abs all any collect convert display div error exp fill filter findall float Float64 Int Int64 isempty joinpath length log map max maximum min minimum mod ones open parse print println push! rand range reduce reshape round similar size sort sqrt String string sum typeof vcat zeros zip",
    ),
    comment: /^(?:#=[\s\S]*?(?:=#|$)|#[^\n]*)/,
    opening: /^("""|"|`)/,
    ending: () => false,
    // A quote after a name turns a matrix over; around one character it is that character.
    literal: /^'(?:\\[^'\n]+|[^'\\\n])'/,
    word: /^[A-Za-z_][\w!]*/,
    defines: words("function struct macro"),
    member: ".",
  },
};
const NUMBER =
  /^(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?(?:[jJL]|im\b)?)/;

/**
 * A cell's code as the pieces the read face draws. A small tokenizer of its own, so that the read face needs no
 * editor: the editor (Monaco) colours the same names with the scheme's colours. The pieces always add up to the source.
 * A language it does not know is drawn plain.
 */
export function highlightCode(source: string, language = "python"): Piece[] {
  const syntax = SYNTAXES[language];
  if (syntax === undefined) return source === "" ? [] : [{ text: source }];
  const pieces: Piece[] = [];
  const push = (text: string, cls: string | undefined) => {
    if (text === "") return;
    const last = pieces[pieces.length - 1];
    if (last !== undefined && last.cls === cls) last.text += text;
    else pieces.push(cls === undefined ? { text } : { text, cls });
  };
  let at = 0;
  let afterDef = false;
  while (at < source.length) {
    const rest = source.slice(at);
    const ch = rest[0] as string;
    const comment = syntax.comment.exec(rest);
    if (comment) {
      push(comment[0], "c");
      at += comment[0].length;
      continue;
    }
    const literal = syntax.literal?.exec(rest);
    if (literal) {
      push(literal[0], "s");
      at += literal[0].length;
      continue;
    }
    const opening = syntax.opening.exec(rest);
    if (opening) {
      const quote = opening[1] as string;
      let end = opening[0].length;
      for (; end < rest.length; end++) {
        if (rest[end] === "\\") end++;
        else if (rest.startsWith(quote, end)) {
          end += quote.length;
          break;
        } else if (syntax.ending(quote) && rest[end] === "\n") break;
      }
      const text = rest.slice(0, Math.min(end, rest.length));
      push(text, "s");
      at += text.length;
      afterDef = false;
      continue;
    }
    const word = syntax.word.exec(rest);
    if (word) {
      const name = word[0];
      // A method that is called (`np.log10(`) is written as a function; one that is only named is not.
      const before = source[at - 1];
      const called =
        before !== undefined && syntax.member.includes(before) && source[at + name.length] === "(";
      const cls = syntax.keywords.has(name)
        ? "k"
        : afterDef || called
          ? "f"
          : syntax.builtins.has(name)
            ? "b"
            : undefined;
      afterDef = syntax.defines.has(name);
      push(name, cls);
      at += name.length;
      continue;
    }
    const number = /^\d|^\.\d/.test(rest) ? NUMBER.exec(rest) : null;
    if (number) {
      push(number[0], "n");
      at += number[0].length;
      continue;
    }
    if (!/\s/.test(ch)) afterDef = false;
    push(ch, undefined);
    at += 1;
  }
  return pieces;
}
