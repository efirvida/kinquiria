import { type RefObject, useEffect } from "react";

type Place = RefObject<HTMLElement | null> | undefined;
/** What is on the page by its id, a question of the agent or a conversation: nobody needs a message to find it. */
const onPage = new Map<string, Place[]>();

/** Whether it is drawn, and not in a tab of the dock that is not the one shown. */
export const isOnScreen = (id: string): boolean =>
  (onPage.get(id) ?? []).some((place) => place?.current?.checkVisibility() ?? true);

/** Said by what draws it, while it is on the page. `place`: what holds it, when it can be there and not be seen. */
export function useOnScreen(id: string, place?: Place): void {
  useEffect(() => {
    onPage.set(id, [...(onPage.get(id) ?? []), place]);
    return () => {
      const left = [...(onPage.get(id) ?? [])];
      left.splice(left.indexOf(place), 1);
      if (left.length > 0) onPage.set(id, left);
      else onPage.delete(id);
    };
  }, [id, place]);
}
