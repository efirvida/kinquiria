import katex from "katex";
import { createElement, type ReactNode, useMemo } from "react";
import { type MathTree, mathToTree } from "./math-tree";

function toElements(tree: MathTree | string, key: number | string): ReactNode {
  if (typeof tree === "string") return tree;
  return createElement(
    tree.tag,
    { ...tree.attrs, key },
    ...tree.children.map((c, i) => toElements(c, i)),
  );
}

/** KaTeX's MathML for `src` as a safe tree, or undefined when it cannot be drawn. */
function render(src: string, display: boolean): MathTree | undefined {
  try {
    const markup = katex.renderToString(src, {
      output: "mathml",
      throwOnError: false,
      trust: false,
      displayMode: display,
    });
    const doc = new DOMParser().parseFromString(markup, "text/html");
    const math = doc.querySelector("math");
    if (math === null || doc.querySelector(".katex-error") !== null) return undefined;
    return mathToTree(math);
  } catch {
    return undefined;
  }
}

/**
 * An equation. KaTeX writes MathML only (the app's CSP allows no inline style and ships no KaTeX fonts); the
 * result is copied through a whitelist, never inserted as markup. What cannot be drawn is shown as its source.
 */
export function Equation({ src, display = false }: { src: string; display?: boolean }) {
  const tree = useMemo(() => render(src, display), [src, display]);
  if (tree === undefined) return <code className="math">{src}</code>;
  return <>{toElements(tree, "math")}</>;
}
