/** What a piece of the page is, to draw it and to open it: its text is all that the page knows of it. */
import { treeOf } from "./read.ts";

export type Drawn =
  /** A formula, with its text between the signs. */
  | { readonly kind: "math"; readonly latex: string }
  | { readonly kind: "image"; readonly src: string; readonly alt: string }
  | { readonly kind: "break" }
  /** What only this page cannot write: it is read as any Markdown. */
  | { readonly kind: "page" }
  | { readonly kind: "source" };

/** A block of the file that is kept as it is written. */
export function drawnBlock(source: string): Drawn {
  if (source.startsWith("---\n")) return { kind: "source" };
  const [one, ...more] = treeOf(source).children;
  if (one === undefined || more.length > 0) return { kind: "source" };
  if (one.type === "math") return { kind: "math", latex: one.value };
  return one.type === "html" || one.type === "definition" || one.type === "footnoteDefinition"
    ? { kind: "source" }
    : { kind: "page" };
}

/** What is inside the words. */
export function drawnInset(source: string): Drawn {
  if (/^<br\s*\/?>$/i.test(source)) return { kind: "break" };
  const [block] = treeOf(source).children;
  const one = block?.type === "paragraph" && block.children.length === 1 ? block.children[0] : null;
  if (one?.type === "inlineMath") return { kind: "math", latex: one.value };
  if (one?.type === "image") return { kind: "image", src: one.url, alt: one.alt ?? "" };
  return { kind: "source" };
}

/** A formula with its signs, as they were: `$x$` in the words, `$$` over and under it alone. */
export function formulaOf(latex: string, before: string | undefined, alone: boolean): string {
  const own = latex.trim();
  if (alone) return `$$\n${own}\n$$`;
  const signs = /^\$+/.exec(before ?? "$")?.[0] ?? "$";
  return signs + own.replace(/\s*\n\s*/g, " ") + signs;
}
