import { type RefObject, useEffect, useState } from "react";
import type { AnswerSelection } from "./answer-notes";
import { plainCitation } from "./citations";
import type { Citation } from "./types";

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();

/**
 * The text the person has selected inside an answer (`.msg-body[data-message]`), for the selection toolbar and
 * "Make a note from selection". The selection's words are read from the page with each citation turned into plain
 * text; the passage cards inside it are left out. A selection that leaves one answer is not one.
 */
export function useAnswerSelection(
  root: RefObject<HTMLElement | null>,
  citationsOf: (messageId: string) => readonly Citation[],
  enabled: boolean,
): AnswerSelection | undefined {
  const [selection, setSelection] = useState<AnswerSelection>();
  useEffect(() => {
    if (!enabled) return;
    const read = (): void => {
      const found = document.getSelection();
      const container = root.current;
      if (!found || !container || found.rangeCount === 0 || found.isCollapsed) {
        // The buttons that act on a selection keep it while they are used.
        const active = document.activeElement;
        if (active instanceof Element && active.closest("[data-keeps-selection]")) return;
        setSelection(undefined);
        return;
      }
      const range = found.getRangeAt(0);
      const common =
        range.commonAncestorContainer instanceof Element
          ? range.commonAncestorContainer
          : range.commonAncestorContainer.parentElement;
      const body = common?.closest<HTMLElement>("[data-message]");
      if (!body || !container.contains(body)) {
        setSelection(undefined);
        return;
      }
      const messageId = body.dataset.message ?? "";
      const citations = citationsOf(messageId);
      const cited = new Set<number>();
      const words = (asLabel: boolean): string => {
        const fragment = range.cloneContents();
        for (const card of fragment.querySelectorAll(".cite-card")) card.remove();
        for (const mark of fragment.querySelectorAll<HTMLElement>("a.cite-n")) {
          const n = Number(mark.dataset.n);
          const label = citations.find((c) => c.n === n)?.label;
          if (Number.isInteger(n)) cited.add(n);
          mark.replaceWith(
            document.createTextNode(
              asLabel && label !== undefined ? ` [${plainCitation(label)}]` : `[${n}]`,
            ),
          );
        }
        return squash(fragment.textContent ?? "");
      };
      const text = words(true);
      const quote = words(false);
      if (text === "") {
        setSelection(undefined);
        return;
      }
      const first = range.getClientRects()[0] ?? range.getBoundingClientRect();
      const origin = body.getBoundingClientRect();
      setSelection({
        messageId,
        text,
        quote,
        cited: [...cited].sort((a, b) => a - b),
        left: Math.max(0, first.left - origin.left),
        top: first.top - origin.top,
      });
    };
    document.addEventListener("selectionchange", read);
    return () => document.removeEventListener("selectionchange", read);
  }, [root, citationsOf, enabled]);
  return selection;
}
