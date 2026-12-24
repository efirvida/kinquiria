import { useSyncExternalStore } from "react";
import { getAppearance, resolvedMode } from "../../appearance/appearance";
import { HEX, type PageColours } from "./page-colours";

const subscribe = (listener: () => void) => {
  window.addEventListener("gs-appearance", listener);
  const theme = new MutationObserver(listener);
  theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  system.addEventListener("change", listener);
  return () => {
    window.removeEventListener("gs-appearance", listener);
    theme.disconnect();
    system.removeEventListener("change", listener);
  };
};
let kept: PageColours | undefined;
const read = (): PageColours | undefined => {
  if (getAppearance().pdfPages === "original" || resolvedMode() === "light") return undefined;
  const style = getComputedStyle(document.documentElement);
  const ink = style.getPropertyValue("--ink").trim();
  const paper = style.getPropertyValue("--surface").trim();
  if (!HEX.test(ink) || !HEX.test(paper)) return undefined;
  if (kept?.ink !== ink || kept.paper !== paper) kept = { ink, paper };
  return kept;
};
/** What the pages are drawn with now: the theme's colours in a dark theme, nothing when the document keeps its own. */
export const usePageColours = (): PageColours | undefined => useSyncExternalStore(subscribe, read);
