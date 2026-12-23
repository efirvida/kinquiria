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

const KEYWORDS = new Set(
  "False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case".split(
    " ",
  ),
);
const BUILTINS = new Set(
  "abs all any bin bool bytes callable chr dict dir divmod enumerate eval filter float format frozenset getattr hasattr hash hex id input int isinstance issubclass iter len list map max min next object oct open ord pow print range repr reversed round set setattr slice sorted str sum super tuple type vars zip".split(
    " ",
  ),
);
/** A string literal's start: an optional prefix, then one or three quotes. */
const OPENING = /^(?:[rRbBuUfF]{1,2})?('''|"""|'|")/;
const NUMBER =
  /^(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?[jJ]?)/;

/**
 * A cell's Python as the pieces the read face draws. A small tokenizer of its own, so that the read face needs no
 * editor: the editor (Monaco) colours the same names with the scheme's colours. The pieces always add up to the source.
 */
export function highlightPython(source: string): Piece[] {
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
    if (ch === "#") {
      const end = rest.indexOf("\n");
      const text = end < 0 ? rest : rest.slice(0, end);
      push(text, "c");
      at += text.length;
      continue;
    }
    const opening = OPENING.exec(rest);
    if (opening) {
      const quote = opening[1] as string;
      let end = opening[0].length;
      for (; end < rest.length; end++) {
        if (rest[end] === "\\") end++;
        else if (rest.startsWith(quote, end)) {
          end += quote.length;
          break;
        } else if (quote.length === 1 && rest[end] === "\n") break;
      }
      const text = rest.slice(0, Math.min(end, rest.length));
      push(text, "s");
      at += text.length;
      afterDef = false;
      continue;
    }
    const word = /^[A-Za-z_]\w*/.exec(rest);
    if (word) {
      const name = word[0];
      // A method that is called (`np.log10(`) is written as a function; one that is only named is not.
      const called = source[at - 1] === "." && source[at + name.length] === "(";
      const cls = KEYWORDS.has(name)
        ? "k"
        : afterDef || called
          ? "f"
          : BUILTINS.has(name)
            ? "b"
            : undefined;
      afterDef = name === "def" || name === "class";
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
