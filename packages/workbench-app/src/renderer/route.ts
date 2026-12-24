import { useSyncExternalStore } from "react";

export type Route =
  | "start"
  | "library"
  | "bibliometrics"
  | "keywords"
  | "review-queue"
  | "taxonomy"
  | "theme"
  | "vocabulary-map"
  | "manage"
  | "import"
  | "imports"
  | "files"
  | "agent"
  | "discover"
  | "manuscript"
  | "map"
  | "notebook"
  | "environments"
  | "ledger"
  | "reader"
  | "settings"
  | "settings-models"
  | "settings-sources"
  | "settings-notebooks"
  | "settings-latex"
  | "settings-appearance"
  | "settings-notifications"
  | "settings-permissions"
  | "settings-about";

export const HREF: Record<Route, string> = {
  start: "#/start",
  library: "#/library",
  bibliometrics: "#/library/bibliometrics",
  keywords: "#/library/keywords",
  "review-queue": "#/library/review-queue",
  taxonomy: "#/library/taxonomy",
  theme: "#/library/theme",
  "vocabulary-map": "#/library/vocabulary-map",
  manage: "#/library/manage",
  import: "#/library/import",
  imports: "#/library/imports",
  files: "#/files",
  agent: "#/agent",
  discover: "#/discover",
  manuscript: "#/manuscript",
  map: "#/map",
  notebook: "#/notebook",
  environments: "#/environments",
  ledger: "#/ledger",
  reader: "#/reader",
  settings: "#/settings",
  "settings-models": "#/settings/models",
  "settings-sources": "#/settings/sources",
  "settings-notebooks": "#/settings/notebooks",
  "settings-latex": "#/settings/latex",
  "settings-appearance": "#/settings/appearance",
  "settings-notifications": "#/settings/notifications",
  "settings-permissions": "#/settings/permissions",
  "settings-about": "#/settings/about",
};

/** The page of one theme: its library and its id travel in the address, so a reload opens the same theme. */
export const themeHref = (libraryId: string, themeId: string): string =>
  `${HREF.theme}/${encodeURIComponent(libraryId)}/${encodeURIComponent(themeId)}`;
export function themeTarget(
  hash: string,
): { readonly libraryId: string; readonly themeId: string } | undefined {
  const [, libraryId, themeId] = /^#\/library\/theme\/([^/]+)\/([^/]+)$/.exec(hash) ?? [];
  return libraryId === undefined || themeId === undefined
    ? undefined
    : { libraryId: decodeURIComponent(libraryId), themeId: decodeURIComponent(themeId) };
}

/** The page of one review by a panel: its id travels in the address, so a reload opens the same review. */
export const reviewHref = (id: string): string => `${HREF.agent}/review/${id}`;
export const reviewTarget = (hash: string): string | undefined =>
  /^#\/agent\/review\/([\w-]+)$/.exec(hash)?.[1];

/** An unknown hash, such as the browser mode's `#token=…`, shows the Library table. */
export function parseRoute(hash: string): Route {
  // The reader's target travels in the hash (views/reader/target.ts), so a reload reopens the same PDF.
  if (/^#\/reader(\?.*)?$/.test(hash)) return "reader";
  if (/^#\/discover\/(ask|sources|build|build-\d+|citations|options|details)$/.test(hash))
    return "discover";
  // Earlier names of two places of Settings, still found in links a person kept.
  if (hash === "#/settings/providers") return "settings-models";
  if (hash === "#/settings/tools") return "settings-notebooks";
  if (themeTarget(hash) !== undefined) return "theme";
  if (reviewTarget(hash) !== undefined) return "agent";
  // A place of a Settings page, or a question it opens with: "#/settings/permissions/isolate".
  const [page] = /^#\/settings\/[a-z]+(?=\/)/.exec(hash) ?? [hash];
  return (Object.keys(HREF) as Route[]).find((route) => HREF[route] === page) ?? "library";
}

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

const subscribe = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};

export const useReviewTarget = (): string | undefined =>
  reviewTarget(useSyncExternalStore(subscribe, () => window.location.hash));
export const useRoute = (): Route =>
  parseRoute(useSyncExternalStore(subscribe, () => window.location.hash));

/** The part of the address after a Settings page: a place on it, or the question it opens with. */
export const settingsPlace = (hash: string): string | undefined =>
  hash === "#/settings/providers" ? "connect" : /^#\/settings\/[a-z]+\/([a-z-]+)$/.exec(hash)?.[1];
export const useSettingsPlace = (): string | undefined =>
  settingsPlace(useSyncExternalStore(subscribe, () => window.location.hash));
/** The address of a place of a Settings page. */
export const settingsAt = (route: Extract<Route, `settings-${string}`>, place: string): string =>
  `${HREF[route]}/${place}`;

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

/** Files opens with the field for the name of a new file (Start's "New file"). */
let newFileAsked = false;
export const goNewFile = (): void => {
  newFileAsked = true;
  go("files");
};
export const takeNewFileAsked = (): boolean => {
  const asked = newFileAsked;
  newFileAsked = false;
  return asked;
};

/**
 * What the search builder of Discover opens with: a keyword, a preferred term, a theme or several of them (ADR-0074
 * decision 2). Each one is a concept of the search. It travels here for the same reason as the import folder.
 */
export interface BuildTerm {
  readonly name: string;
  readonly kind: "concept" | "keyword" | "theme";
  /** A preferred term's other forms. */
  readonly labels?: readonly string[];
  /** The keywords a theme searches. */
  readonly members?: readonly string[];
}
let pendingBuild: readonly BuildTerm[] | undefined;
export const goBuild = (terms: readonly BuildTerm[]): void => {
  pendingBuild = terms;
  go("discover");
};
export const takePendingBuild = (): readonly BuildTerm[] | undefined => {
  const terms = pendingBuild;
  pendingBuild = undefined;
  return terms;
};

/** Pending cross-view handoffs are workspace-local, never carried into another project. */
export const resetProjectNavigation = (): void => {
  importAsked = undefined;
  newFileAsked = false;
  pendingFile = undefined;
  pendingReference = undefined;
  pendingClaim = undefined;
  pendingBuild = undefined;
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
