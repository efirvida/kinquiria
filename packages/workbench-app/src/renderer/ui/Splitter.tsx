import { useLingui } from "@lingui/react/macro";
import { useEffect } from "react";
import { Divider } from "./Divider";
import {
  LIMITS,
  type PanelId,
  resetPanel,
  resizePanel,
  startPanels,
  togglePanel,
  usePanels,
} from "./panels";

const STEP = 16;

/**
 * The drag handle on the edge of the side panel or the dock. It is a focusable separator: arrows
 * resize, Home and End go to the limits, Enter hides or shows, double-click resets. Ctrl+B and Ctrl+J
 * hide and show the side panel and the dock from anywhere.
 */
export function Splitter({ panel }: { panel: PanelId }) {
  const { t } = useLingui();
  const sizes = usePanels();
  const { width, hidden } = sizes[panel];
  const { min, max } = LIMITS[panel];

  useEffect(() => startPanels(), []);

  return (
    <Divider
      className={`splitter splitter-${panel}${hidden ? " is-collapsed" : ""}`}
      label={
        panel === "side"
          ? t`Side panel width. Arrows resize, Enter hides or shows.`
          : t`Dock width. Arrows resize, Enter hides or shows.`
      }
      value={hidden ? min : width}
      now={hidden ? 0 : width}
      min={min}
      max={max}
      step={STEP}
      towards={panel === "side" ? 1 : -1}
      onChange={(value) => resizePanel(panel, value)}
      onEnter={() => togglePanel(panel)}
      onReset={() => resetPanel(panel)}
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
