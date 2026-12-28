import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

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
  const node = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `of` is not read here; it changes what the tooltip holds, and so its height.
  useLayoutEffect(() => {
    const height = node.current?.offsetHeight ?? 0;
    setTop(at.top - height >= 4 ? at.top - height : at.bottom);
  }, [at.top, at.bottom, of]);
  return (
    <div
      ref={node}
      className={`cm-tooltip cm-tooltip-hover${className === undefined ? "" : ` ${className}`}`}
      style={{ left: at.left, top: top ?? -9999 }}
      role="tooltip"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
    >
      {children}
    </div>
  );
}
