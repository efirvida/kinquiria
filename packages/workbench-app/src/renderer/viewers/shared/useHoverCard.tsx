import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { TextEditorHandle } from "../../ui/TextEditor";
import { HoverTip } from "./HoverTip";

/** How long the pointer rests on a word before it is said what it is. */
const REST_MS = 350;

/** The card over the word where the pointer rests: `about` says what goes in it, or nothing. */
export function useHoverCard(
  editor: RefObject<TextEditorHandle | null>,
  about: (offset: number) => Promise<ReactNode | undefined>,
): { onHover(offset: number | undefined): void; readonly card: ReactNode } {
  const [tip, setTip] = useState<{
    readonly at: { left: number; top: number; bottom: number };
    readonly said: ReactNode;
  }>();
  const resting = useRef<{ timer?: ReturnType<typeof setTimeout>; mine: number }>({ mine: 0 });
  useEffect(() => () => clearTimeout(resting.current.timer), []);
  const hide = () => {
    const now = resting.current;
    now.mine++;
    clearTimeout(now.timer);
    now.timer = setTimeout(() => setTip(undefined), 120);
  };
  return {
    onHover(offset) {
      hide();
      if (offset === undefined) return;
      const now = resting.current;
      const { mine } = now;
      setTimeout(async () => {
        if (mine !== now.mine) return;
        const said = await about(offset);
        const at = editor.current?.rectOf(offset);
        if (mine === now.mine && at !== undefined && said !== undefined) setTip({ at, said });
      }, REST_MS);
    },
    card: tip && (
      <HoverTip
        at={tip.at}
        of={tip}
        className="ln-tip"
        onEnter={() => clearTimeout(resting.current.timer)}
        onLeave={hide}
      >
        {tip.said}
      </HoverTip>
    ),
  };
}
