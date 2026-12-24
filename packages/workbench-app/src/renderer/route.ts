import { useSyncExternalStore } from "react";

export type Route =
  | "start"
  | "library"
  | "bibliometrics"
  | "keywords"
  | "review-queue"
  | "taxonomy"
  | "vocabulary-map"
  | "manage"
  | "import"
  | "imports"
  | "files"
  | "agent"
  | "discover"
  | "manuscript"
  | "notes"
  | "map"
  | "notebook"
  | "environments"
  | "ledger"
  | "reader"
  | "settings"
  | "settings-models"
  | "settings-providers"
  | "settings-sources"
  | "settings-tools"
  | "settings-latex"
  | "settings-appearance"
  | "settings-notifications";

export const HREF: Record<Route, string> = {
  start: "#/start",
  library: "#/library",
  bibliometrics: "#/library/bibliometrics",
  keywords: "#/library/keywords",
  "review-queue": "#/library/review-queue",
  taxonomy: "#/library/taxonomy",
  "vocabulary-map": "#/library/vocabulary-map",
  manage: "#/library/manage",
  import: "#/library/import",
  imports: "#/library/imports",
  files: "#/files",
  agent: "#/agent",
  discover: "#/discover",
  manuscript: "#/manuscript",
  notes: "#/notes",
  map: "#/map",
  notebook: "#/notebook",
  environments: "#/environments",
  ledger: "#/ledger",
  reader: "#/reader",
  settings: "#/settings",
  "settings-models": "#/settings/models",
  "settings-providers": "#/settings/providers",
  "settings-sources": "#/settings/sources",
  "settings-tools": "#/settings/tools",
  "settings-latex": "#/settings/latex",
  "settings-appearance": "#/settings/appearance",
  "settings-notifications": "#/settings/notifications",
};

/** An unknown hash, such as the browser mode's `#token=…`, shows the Library table. */
export function parseRoute(hash: string): Route {
  // The reader's target travels in the hash (views/reader/target.ts), so a reload reopens the same PDF.
  if (/^#\/reader(\?.*)?$/.test(hash)) return "reader";
  // So do the note and the map that are open.
  if (/^#\/notes(\?.*)?$/.test(hash)) return "notes";
  if (/^#\/map(\?.*)?$/.test(hash)) return "map";
  if (/^#\/discover\/(ask|sources|build|build-\d+|citations|options|details)$/.test(hash))
    return "discover";
  return (Object.keys(HREF) as Route[]).find((route) => HREF[route] === hash) ?? "library";
}

/** The address of a note, by its path; and of a map, with the note to select on it. */
export const noteHref = (path: string): string =>
  `${HREF.notes}?${new URLSearchParams({ note: path })}`;
export const mapHref = (path: string, note?: string): string =>
  `${HREF.map}?${new URLSearchParams({ path, ...(note === undefined ? {} : { note }) })}`;
/** One value of the address on screen (`#/notes?note=…`), and nothing when the address does not have it. */
export const addressValue = (hash: string, name: string): string | undefined => {
  const at = hash.indexOf("?");
  return at < 0 ? undefined : new URLSearchParams(hash.slice(at + 1)).get(name) || undefined;
};
export const useAddressValue = (name: string): string | undefined =>
  useSyncExternalStore(subscribe, () => addressValue(window.location.hash, name));

/**
 * The Library page the person was on before a PDF tab (the reader is a tab of the Library, ADR-0056):
 * closing that tab returns there. It is any Library address except the reader's own.
 */
let lastLibraryHash = HREF.library;
const rememberLibraryPage = (): void => {
  const { hash } = window.location;
  if (hash.startsWith("#/library") || parseRoute(hash) === "discover") lastLibraryHash = hash;
};
if (typeof window !== "undefined") {
  rememberLibraryPage();
  window.addEventListener("hashchange", rememberLibraryPage);
}
export const previousLibraryHash = (): string => lastLibraryHash;

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

export const useRoute = (): Route =>
  parseRoute(useSyncExternalStore(subscribe, () => window.location.hash));

export const go = (route: Route): void => {
  window.location.hash = HREF[route];
};

/**
 * A new import of a folder of PDFs, asked for from another place: a menu, or the Files view, which names the folder. The
 * route is a bare hash, so the request travels here; the import page takes it when it opens, or when the event says so.
 */
let importAsked: { folder: string } | undefined;
export const goImport = (folder = ""): void => {
  importAsked = { folder };
  go("import");
  window.dispatchEvent(new Event("kinquiria-import"));
};
export const takeImportAsked = (): { folder: string } | undefined => {
  const asked = importAsked;
  importAsked = undefined;
  return asked;
};

/** The file the Manuscripts entry opens in Files: the project's main manuscript, else the first `.tex` file. */
export const mainManuscript = (list: {
  files: readonly { path: string }[];
  main?: string | undefined;
}): string | undefined => list.main ?? list.files[0]?.path;

/**
 * The file another view asks Files to open (the Manuscripts entry opens the project's main manuscript). Like the import
 * folder, it travels here because the route is a bare hash; Files takes it when it opens.
 */
let pendingFile: string | undefined;
export const goFile = (path: string | undefined): void => {
  pendingFile = path;
  if (parseRoute(window.location.hash) === "files")
    window.dispatchEvent(new Event("kinquiria-file"));
  else go("files");
};
export const takePendingFile = (): string | undefined => {
  const path = pendingFile;
  pendingFile = undefined;
  return path;
};

/** Asks for a notebook from another place; the workbench, which keeps the open ones, opens it in Analysis. */
export const goNotebook = (path: string): void => {
  window.dispatchEvent(new CustomEvent("kinquiria-notebook", { detail: path }));
};

/** Pending cross-view handoffs are workspace-local, never carried into another project. */
export const resetProjectNavigation = (): void => {
  importAsked = undefined;
  pendingFile = undefined;
  pendingReference = undefined;
  pendingClaim = undefined;
};

/**
 * The reference another view asks the Library to open. Like the import folder, it travels here
 * because the route is a bare hash; the Library takes it when it opens.
 */
let pendingReference: string | undefined;
export const goReference = (qualifiedRef: string): void => {
  pendingReference = qualifiedRef;
  if (parseRoute(window.location.hash) === "library")
    window.dispatchEvent(new Event("kinquiria-reference"));
  else go("library");
};
export const takePendingReference = (): string | undefined => {
  const ref = pendingReference;
  pendingReference = undefined;
  return ref;
};

/** The claim another view asks Claims to open; Claims takes it when it opens. */
let pendingClaim: string | undefined;
export const goClaim = (id: string): void => {
  pendingClaim = id;
  go("ledger");
};
export const takePendingClaim = (): string | undefined => {
  const id = pendingClaim;
  pendingClaim = undefined;
  return id;
};
