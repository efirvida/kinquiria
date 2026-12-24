import { useEffect } from "react";

/** The questions of the agent whose card is on the page: nobody needs a message to find them. */
const onPage = new Set<string>();
export const isAskedHere = (dialogId: string): boolean => onPage.has(dialogId);

/** Said by the card of a question while it is on the page. */
export function useAskedHere(dialogId: string): void {
  useEffect(() => {
    onPage.add(dialogId);
    return () => {
      onPage.delete(dialogId);
    };
  }, [dialogId]);
}
