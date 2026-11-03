/**
 * The DOM side of anchoring: the text layer's spans are the page text's items (`textDivs[i]` is item
 * `i`), so a selection's ends are found by the span they are in, and a range of the page text is
 * turned back into client rectangles by a Range over the same spans.
 */
import { type Box, itemAt, type PageText, type TextPoint } from "./anchor";

const spanOf = (node: Node | null, spans: ReadonlyMap<Element, number>): Element | undefined => {
  let current: Node | null = node;
  while (current !== null) {
    if (current instanceof Element && spans.has(current)) return current;
    current = current.parentNode;
  }
  return undefined;
};

/** The item and character offset a Range end stands for, or undefined when it is outside the text layer. */
export function pointOfBoundary(
  layer: HTMLElement,
  spans: ReadonlyMap<Element, number>,
  container: Node,
  offset: number,
  end: boolean,
): TextPoint | undefined {
  if (!layer.contains(container)) return undefined;
  const inside = spanOf(container, spans);
  if (inside !== undefined) {
    const item = spans.get(inside) ?? 0;
    const length = inside.textContent?.length ?? 0;
    if (container.nodeType === Node.TEXT_NODE) return { item, offset: Math.min(offset, length) };
    // The boundary is in the span element itself: before or after its text.
    return { item, offset: offset === 0 ? 0 : length };
  }
  // The boundary is in the layer (or a wrapper) between spans: the child it points at.
  const child = container.childNodes[end ? Math.max(0, offset - 1) : offset];
  const next = child === undefined ? undefined : spanOf(child, spans);
  const nested =
    next ??
    (child instanceof Element ? [...spans.keys()].find((span) => child.contains(span)) : undefined);
  if (nested === undefined) return undefined;
  const item = spans.get(nested) ?? 0;
  return { item, offset: end ? (nested.textContent?.length ?? 0) : 0 };
}

const boxOf = (rect: DOMRect): Box => ({
  left: rect.left,
  top: rect.top,
  width: rect.width,
  height: rect.height,
});

/** The client rectangles of a range of the page text, one or more per line. */
export function rectsOfTextRange(
  divs: readonly HTMLElement[],
  page: PageText,
  start: number,
  end: number,
): Box[] {
  const first = itemAt(page, start);
  const last = itemAt(page, Math.max(start, end - 1));
  const boxes: Box[] = [];
  for (let item = first; item <= last; item++) {
    const div = divs[item];
    const text = div?.firstChild;
    if (div === undefined || text === null || text === undefined) continue;
    const from = Math.max(0, start - (page.starts[item] ?? 0));
    const to = Math.min(div.textContent?.length ?? 0, end - (page.starts[item] ?? 0));
    if (to <= from) continue;
    const range = document.createRange();
    range.setStart(text, from);
    range.setEnd(text, to);
    for (const rect of range.getClientRects()) boxes.push(boxOf(rect));
  }
  return boxes;
}

export const boxesOfRange = (range: Range): Box[] => [...range.getClientRects()].map(boxOf);
