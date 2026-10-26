import { type KeyboardEvent, type PointerEvent, useEffect } from "react";
import {
  LIMITS,
  type PanelId,
  resetPanel,
  resizePanel,
  startPanels,
  togglePanel,
  usePanels,
} from "./panels";

const LABEL: Record<PanelId, string> = { side: "Side panel", dock: "Dock" };
const STEP = 16;

/**
 * The drag handle on the edge of the side panel or the dock. It is a focusable separator: arrows
 * resize, Home and End go to the limits, Enter hides or shows, double-click resets. Ctrl+B and Ctrl+J
 * hide and show the side panel and the dock from anywhere.
 */
export function Splitter({ panel }: { panel: PanelId }) {
  const sizes = usePanels();
  const { width, hidden } = sizes[panel];
  const { min, max } = LIMITS[panel];

  useEffect(() => startPanels(), []);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const start = event.clientX;
    const origin = hidden ? min : width;
    const sign = panel === "side" ? 1 : -1;
    const move = (at: globalThis.PointerEvent) =>
      resizePanel(panel, origin + sign * (at.clientX - start));
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const grow = panel === "side" ? "ArrowRight" : "ArrowLeft";
    const shrink = panel === "side" ? "ArrowLeft" : "ArrowRight";
    if (event.key === grow) resizePanel(panel, width + STEP);
    else if (event.key === shrink) resizePanel(panel, width - STEP);
    else if (event.key === "Home") resizePanel(panel, min);
    else if (event.key === "End") resizePanel(panel, max);
    else if (event.key === "Enter") togglePanel(panel);
    else return;
    event.preventDefault();
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> cannot take focus or the arrow keys the way a splitter must
    <div
      className={`splitter splitter-${panel}${hidden ? " is-collapsed" : ""}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={`${LABEL[panel]} width. Arrows resize, Enter hides or shows.`}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={hidden ? 0 : width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() => resetPanel(panel)}
    />
  );
}

/** Ctrl+B hides the side panel, Ctrl+J the dock; the same key shows it again. */
export function usePanelShortcuts() {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key === "b") togglePanel("side");
      else if (key === "j") togglePanel("dock");
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
