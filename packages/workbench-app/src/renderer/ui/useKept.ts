import { useCallback, useState } from "react";

/** Whether a part of a page is shown: it is until the person hides it, and that is remembered on this computer. */
export function useKept(key: string): readonly [boolean, (shown: boolean) => void] {
  const [shown, setShown] = useState(() => {
    try {
      return localStorage.getItem(key) !== "hidden";
    } catch {
      return true;
    }
  });
  const show = useCallback(
    (next: boolean) => {
      setShown(next);
      try {
        localStorage.setItem(key, next ? "shown" : "hidden");
      } catch {
        // Storage blocked: it is so until the page is closed.
      }
    },
    [key],
  );
  return [shown, show];
}
