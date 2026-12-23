import {
  type AnnotationColor,
  DEFAULT_ANNOTATION_COLOR,
  isAnnotationColor,
} from "@kinquiria/library/annotations";
import { useCallback, useState } from "react";

const KEY = "kinquiria.highlightColour";
const kept = (): AnnotationColor => {
  try {
    const color = window.sessionStorage.getItem(KEY);
    if (isAnnotationColor(color)) return color;
  } catch {
    // Storage may be unavailable; the colour then lasts until the reload.
  }
  return DEFAULT_ANNOTATION_COLOR;
};

/** The colour new highlights get: yellow until the person picks another, and remembered for the session. */
export function useHighlightColour() {
  const [color, setNow] = useState(kept);
  const setColor = useCallback((next: AnnotationColor) => {
    setNow(next);
    try {
      window.sessionStorage.setItem(KEY, next);
    } catch {
      // See above.
    }
  }, []);
  return [color, setColor] as const;
}
