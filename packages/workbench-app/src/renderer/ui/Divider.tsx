import type { KeyboardEvent, PointerEvent } from "react";

/**
 * The handle between two parts of the page, as a focusable separator: dragging and the arrows resize, Home and End go to the
 * limits, double-click resets. `value` is in the unit of its owner; `perPixel` says how much of it a pixel is.
 */
export function Divider({
  className,
  label,
  stacked = false,
  value,
  now = value,
  min,
  max,
  step,
  towards = 1,
  perPixel = () => 1,
  onChange,
  onEnter,
  onReset,
}: {
  className: string;
  label: string;
  /** The parts are one above the other. */
  stacked?: boolean;
  /** The size a drag or an arrow starts from. */
  value: number;
  /** The size as it is announced, when that is another. */
  now?: number;
  min: number;
  max: number;
  step: number;
  /** -1 when the part that is measured is after the handle. */
  towards?: 1 | -1;
  perPixel?(): number;
  onChange(value: number): void;
  onEnter?(): void;
  onReset(): void;
}) {
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const place = (at: { clientX: number; clientY: number }) =>
      (stacked ? at.clientY : at.clientX) * perPixel();
    const start = place(event);
    const move = (at: globalThis.PointerEvent) => onChange(value + towards * (place(at) - start));
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const after = stacked ? "ArrowDown" : "ArrowRight";
    const before = stacked ? "ArrowUp" : "ArrowLeft";
    if (event.key === after) onChange(value + towards * step);
    else if (event.key === before) onChange(value - towards * step);
    else if (event.key === "Home") onChange(min);
    else if (event.key === "End") onChange(max);
    else if (event.key === "Enter" && onEnter) onEnter();
    else return;
    event.preventDefault();
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> cannot take focus or the arrow keys the way a splitter must
    <div
      className={className}
      role="separator"
      aria-orientation={stacked ? "horizontal" : "vertical"}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={now}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={onReset}
    />
  );
}
