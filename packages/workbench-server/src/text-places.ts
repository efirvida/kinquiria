/** Places of a text as a language server counts them (a line and a UTF-16 column, from 0) and as offsets into it. */

export interface Position {
  readonly line: number;
  readonly character: number;
}

/** The offset of each line's start, by the three line endings of the protocol. */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let at = 0; at < text.length; at++) {
    const c = text.charCodeAt(at);
    if (c === 13 && text.charCodeAt(at + 1) === 10) at++;
    if (c === 10 || c === 13) starts.push(at + 1);
  }
  return starts;
}

export const offsetOf = (text: string, starts: readonly number[], at: Position): number => {
  const start = starts[Math.min(at.line, starts.length - 1)] ?? 0;
  const next = starts[at.line + 1] ?? text.length + 1;
  return Math.min(start + at.character, Math.max(start, next - 1), text.length);
};
