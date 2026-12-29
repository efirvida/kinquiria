import { type RefObject, useLayoutEffect, useRef, useState } from "react";

/**
 * Where a card that belongs to a word goes: over it, and under it when there is no room over it. `of` is what the card
 * holds: another thing is another height. Until it was measured it is out of sight.
 */
export function useOverOrUnder(
  at: { readonly top: number; readonly bottom: number },
  of: unknown,
  gap = 0,
): { readonly node: RefObject<HTMLDivElement | null>; readonly top: number } {
  const node = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(-9999);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `of` is not read here; it changes the height of the card.
  useLayoutEffect(() => {
    const over = at.top - (node.current?.offsetHeight ?? 0) - gap;
    setTop(over >= 4 ? over : at.bottom + gap);
  }, [at.top, at.bottom, of, gap]);
  return { node, top };
}
