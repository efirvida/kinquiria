import { joinLines } from "@kinquiria/formats";
import { useEffect, useState } from "react";
import { cleanSelection } from "../library/library-edit";

/** Whether a node of the page is inside a PDF page of the reader (its canvas, its text layer or its highlights). */
const inPdf = (node: Node | null): boolean =>
  (node instanceof Element ? node : node?.parentElement)?.closest(".rd-page") != null;

/**
 * The passage of the PDF the person selected last, as one line (docs/design/mockups/reader.html: Use the selected text).
 * It is kept while a caret or a click lands in a field, so one passage can fill several fields, and it is forgotten when the
 * person clicks the PDF with nothing selected. `enabled` is false for an editor that is not beside a PDF: nothing is listened to.
 */
export function usePdfSelection(enabled: boolean): string {
  const [picked, setPicked] = useState("");
  useEffect(() => {
    if (!enabled) return;
    const onChange = () => {
      const selection = window.getSelection();
      if (selection === null) return;
      if (!selection.isCollapsed && inPdf(selection.anchorNode))
        setPicked(
          selection
            .toString()
            .split("\n")
            .map(cleanSelection)
            .reduce((before, line) => (before === "" ? line : joinLines(before, line))),
        );
      else if (selection.isCollapsed && inPdf(selection.anchorNode)) setPicked("");
    };
    onChange();
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, [enabled]);
  return enabled ? picked : "";
}
