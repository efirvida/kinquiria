import { useLingui } from "@lingui/react/macro";
import type { EditorState } from "prosemirror-state";
import { type KeyboardEvent, type ReactNode, type RefObject, useState } from "react";
import { FindBar } from "../../../ui/FindBar";
import { foundIn } from "./find";
import type { PageHandle } from "./PageEditor";

/** Whether a key was pressed in this part: the bar, or what is open over the page. */
const isIn = (event: KeyboardEvent, where: string): boolean =>
  event.target instanceof Element && event.target.closest(where) !== null;

/** Find in the page (files-text.html #markdown-find): the bar, and the keys that open, move and close it. */
export function usePageFind(
  page: RefObject<PageHandle | null>,
  state: EditorState | undefined,
): { readonly bar: ReactNode; open(): void; onKeyDown(event: KeyboardEvent): void } {
  const { t } = useLingui();
  const [asked, setAsked] = useState<object>();
  const { query, hits, at } = foundIn(state);
  const [now, total] = [at + 1, hits.length];
  const open = () => {
    const selected = page.current?.selected() ?? "";
    if (selected !== "" && !selected.includes("\n")) page.current?.find(selected);
    setAsked({});
  };
  const close = () => {
    setAsked(undefined);
    page.current?.find("");
    page.current?.focus();
  };
  return {
    open,
    onKeyDown(event) {
      const own = event.key.toLowerCase() === "f" && (event.ctrlKey || event.metaKey);
      if (own && !event.altKey && !event.shiftKey) {
        // In the bar, the words that are written there stay.
        if (isIn(event, ".rd-find")) setAsked({});
        else open();
      } else if (asked !== undefined && event.key === "Escape" && !isIn(event, "[role=dialog]"))
        close();
      else if (asked !== undefined && event.key === "F3")
        page.current?.findNext(event.shiftKey ? -1 : 1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    },
    bar: asked && (
      <FindBar
        query={query}
        status={query.trim() === "" ? "" : total === 0 ? t`No match` : t`${now} of ${total}`}
        asked={asked}
        onQuery={(words) => page.current?.find(words)}
        onStep={(by) => page.current?.findNext(by)}
        onClose={close}
      />
    ),
  };
}
