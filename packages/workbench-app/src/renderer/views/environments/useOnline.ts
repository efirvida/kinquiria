import { useSyncExternalStore } from "react";

const listen = (changed: () => void) => {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
};

/** Whether the computer has a network, as the window knows it. */
export const useOnline = (): boolean => useSyncExternalStore(listen, () => navigator.onLine);
