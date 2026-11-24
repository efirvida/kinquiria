/**
 * ANSI colour in an output's text (ADR-0064 decision 4). Only the graphic renditions that carry
 * meaning are kept (colour 0-7 and bright, bold, dim, italic, underline); every other escape
 * sequence is removed, and 256-colour and RGB colours are consumed without a colour of their own,
 * so the page's themes keep their contrast. The result is spans of text and class names, never markup.
 */
export interface AnsiSpan {
  readonly text: string;
  readonly classes: readonly string[];
}

interface Style {
  fg?: number | undefined;
  bg?: number | undefined;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
}

const plain = (): Style => ({ bold: false, dim: false, italic: false, underline: false });

const classesOf = (style: Style): string[] => {
  const classes: string[] = [];
  if (style.fg !== undefined) classes.push(`ansi-fg-${style.fg}`);
  if (style.bg !== undefined) classes.push(`ansi-bg-${style.bg}`);
  if (style.bold) classes.push("ansi-bold");
  if (style.dim) classes.push("ansi-dim");
  if (style.italic) classes.push("ansi-italic");
  if (style.underline) classes.push("ansi-underline");
  return classes;
};

function apply(style: Style, codes: readonly number[]): void {
  for (let at = 0; at < codes.length; at++) {
    const code = codes[at] ?? 0;
    if (code === 0) Object.assign(style, plain(), { fg: undefined, bg: undefined });
    else if (code === 1) style.bold = true;
    else if (code === 2) style.dim = true;
    else if (code === 3) style.italic = true;
    else if (code === 4) style.underline = true;
    else if (code === 22) {
      style.bold = false;
      style.dim = false;
    } else if (code === 23) style.italic = false;
    else if (code === 24) style.underline = false;
    else if (code >= 30 && code <= 37) style.fg = code - 30;
    else if (code >= 90 && code <= 97) style.fg = code - 90;
    else if (code === 39) style.fg = undefined;
    else if (code >= 40 && code <= 47) style.bg = code - 40;
    else if (code >= 100 && code <= 107) style.bg = code - 100;
    else if (code === 49) style.bg = undefined;
    else if (code === 38 || code === 48) {
      // 38;5;n and 38;2;r;g;b: consumed, no colour of their own.
      at += codes[at + 1] === 2 ? 4 : 2;
    }
  }
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: this is what an escape sequence is
const SEQUENCE = /\u001b\[([0-9;:?]*)([ -/]*[@-~])|\u001b[@-_]/g;

export function ansiSpans(text: string): AnsiSpan[] {
  const spans: AnsiSpan[] = [];
  const style = plain();
  let from = 0;
  const push = (to: number) => {
    if (to > from) spans.push({ text: text.slice(from, to), classes: classesOf(style) });
  };
  for (const match of text.matchAll(SEQUENCE)) {
    push(match.index);
    from = match.index + match[0].length;
    if (match[2] === "m") {
      const codes = (match[1] ?? "")
        .split(/[;:]/)
        .map((part) => (part === "" ? 0 : Number.parseInt(part, 10)));
      apply(style, codes.length === 0 ? [0] : codes);
    }
  }
  push(text.length);
  return spans;
}

/** The text with no escape sequence in it. */
export const stripAnsi = (text: string): string =>
  ansiSpans(text)
    .map((span) => span.text)
    .join("");
