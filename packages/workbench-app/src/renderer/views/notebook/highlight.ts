import { StringStream } from "@codemirror/language";
import { python } from "@codemirror/legacy-modes/mode/python";

/** A run of source text and the mockup's class for it (`k` keyword, `s` string, `n` number, `c` comment, `b` built-in, `f` definition). */
export interface Piece {
  text: string;
  cls?: string;
}

/** The styles the Python legacy mode gives its tokens, and the class the mockup's `.src` styles for each. */
const CLASSES: Record<string, string> = {
  keyword: "k",
  string: "s",
  number: "n",
  comment: "c",
  def: "f",
  builtin: "b",
  meta: "f",
};

/** The class of a token style such as `"keyword"`; a style may name several (`"string-2 meta"`), the first known one counts. */
function classOf(style: string | null): string | undefined {
  for (const name of style?.split(" ") ?? []) {
    const found = CLASSES[name];
    if (found !== undefined) return found;
  }
  return undefined;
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

/**
 * A cell's Python as the pieces the read face draws, from the same mode the editor uses, so that a
 * cell looks the same read as edited. The pieces always add up to the source.
 */
export function highlightPython(source: string): Piece[] {
  const state = python.startState?.(2) ?? {};
  const pieces: Piece[] = [];
  const push = (text: string, cls: string | undefined) => {
    if (text === "") return;
    const last = pieces[pieces.length - 1];
    if (last !== undefined && last.cls === cls) last.text += text;
    else pieces.push(cls === undefined ? { text } : { text, cls });
  };
  const lines = source.split("\n");
  lines.forEach((line, index) => {
    const stream = new StringStream(line, 4, 2);
    while (!stream.eol()) {
      stream.start = stream.pos;
      const style = python.token(stream, state);
      // A mode that did not move would loop forever: take one character as plain text.
      if (stream.pos === stream.start) stream.next();
      push(stream.current(), classOf(style));
    }
    if (index < lines.length - 1) push("\n", undefined);
  });
  return pieces;
}
