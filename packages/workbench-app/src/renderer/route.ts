import { useSyncExternalStore } from "react";

export type Route = "library" | "manage" | "same-work" | "import";

export const HREF: Record<Route, string> = {
  library: "#/library",
  manage: "#/library/manage",
  "same-work": "#/library/same-work",
  import: "#/library/import",
};

/** An unknown hash, such as the browser mode's `#token=…`, shows the Library table. */
export function parseRoute(hash: string): Route {
  return (Object.keys(HREF) as Route[]).find((route) => HREF[route] === hash) ?? "library";
}

const subscribe = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};

export const useRoute = (): Route =>
  parseRoute(useSyncExternalStore(subscribe, () => window.location.hash));

export const go = (route: Route): void => {
  window.location.hash = HREF[route];
};
