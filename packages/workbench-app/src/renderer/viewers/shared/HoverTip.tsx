import type { ReactNode } from "react";
import { useOverOrUnder } from "./over-or-under";

/**
 * What the text says when the pointer rests on it, fixed above the word; under it when there is no room above (CodeMirror
 * flips the same way).
 */
export function HoverTip({
  at,
  of,
  className,
  children,
  onEnter,
  onLeave,
}: {
  /** The first character of the word on the screen. */
  at: { left: number; top: number; bottom: number };
  /** What it is about: another thing is another height. */
  of: unknown;
  className?: string;
  children: ReactNode;
  onEnter(): void;
  onLeave(): void;
}) {
  const { node, top } = useOverOrUnder(at, of);
  return (
    <div
      ref={node}
      className={`cm-tooltip cm-tooltip-hover${className === undefined ? "" : ` ${className}`}`}
      style={{ left: at.left, top }}
      role="tooltip"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
    >
      {children}
    </div>
  );
}
