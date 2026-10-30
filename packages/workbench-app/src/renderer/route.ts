import { useSyncExternalStore } from "react";

export type Route =
  | "start"
  | "library"
  | "bibliometrics"
  | "keywords"
  | "review-queue"
  | "taxonomy"
  | "manage"
  | "same-work"
  | "import"
  | "files"
  | "agent"
  | "discover"
  | "manuscript"
  | "map"
  | "notebook"
  | "settings"
  | "settings-models"
  | "settings-providers"
  | "settings-sources"
  | "settings-tools"
  | "settings-notifications";

export const HREF: Record<Route, string> = {
  start: "#/start",
  library: "#/library",
  bibliometrics: "#/library/bibliometrics",
  keywords: "#/library/keywords",
  "review-queue": "#/library/review-queue",
  taxonomy: "#/library/taxonomy",
  manage: "#/library/manage",
  "same-work": "#/library/same-work",
  import: "#/library/import",
  files: "#/files",
  agent: "#/agent",
  discover: "#/discover",
  manuscript: "#/manuscript",
  map: "#/map",
  notebook: "#/notebook",
  settings: "#/settings",
  "settings-models": "#/settings/models",
  "settings-providers": "#/settings/providers",
  "settings-sources": "#/settings/sources",
  "settings-tools": "#/settings/tools",
  "settings-notifications": "#/settings/notifications",
};

/** An unknown hash, such as the browser mode's `#token=…`, shows the Library table. */
export function parseRoute(hash: string): Route {
  if (/^#\/discover\/(ask|sources|build|build-\d+|options|details)$/.test(hash)) return "discover";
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

/**
 * The folder the Files view hands to the import screen. The route is a bare hash, so the folder
 * travels here; the import screen reads it when it opens and then clears it.
 */
let importFolder: string | undefined;
export const goImport = (folder: string): void => {
  importFolder = folder;
  go("import");
};
export const pendingImportFolder = (): string | undefined => importFolder;
export const clearImportFolder = (): void => {
  importFolder = undefined;
};

/** Pending cross-view handoffs are workspace-local, never carried into another project. */
export const resetProjectNavigation = (): void => {
  importFolder = undefined;
  pendingReference = undefined;
};

/**
 * The reference another view asks the Library to open. Like the import folder, it travels here
 * because the route is a bare hash; the Library takes it when it opens.
 */
let pendingReference: string | undefined;
export const goReference = (qualifiedRef: string): void => {
  pendingReference = qualifiedRef;
  go("library");
};
export const takePendingReference = (): string | undefined => {
  const ref = pendingReference;
  pendingReference = undefined;
  return ref;
};
