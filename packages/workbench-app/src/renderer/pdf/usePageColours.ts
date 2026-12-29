import { useSyncExternalStore } from "react";
import { getAppearance, onRestyled, resolvedMode } from "../appearance/appearance";
import { HEX, type PageColours } from "./page-colours";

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
export const usePageColours = (): PageColours | undefined => useSyncExternalStore(onRestyled, read);
