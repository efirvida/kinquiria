import { useSyncExternalStore } from "react";
import type { Insertable } from "./ui/into-manuscript";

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
  | "systematic"
  | "files"
  | "agent"
  | "discover"
  | "manuscript"
  | "notes"
  | "map"
  | "notebook"
  | "environments"
  | "computers"
  | "kept-results"
  | "deposit"
  | "ledger"
  | "reader"
  | "settings"
  | "settings-models"
  | "settings-project"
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
  systematic: "#/library/systematic",
  files: "#/files",
  agent: "#/agent",
  discover: "#/discover",
  manuscript: "#/manuscript",
  notes: "#/notes",
  map: "#/map",
  notebook: "#/notebook",
  environments: "#/environments",
  computers: "#/computers",
  "kept-results": "#/kept-results",
  deposit: "#/deposit",
  ledger: "#/ledger",
  reader: "#/reader",
  settings: "#/settings",
  "settings-models": "#/settings/models",
  "settings-project": "#/settings/project",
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

/** The parts of a systematic review (reviews.html); `edit` is its protocol being changed. */
export const SYSTEMATIC_PARTS = ["screening", "protocol", "extraction", "flow", "edit"] as const;
export type SystematicPart = (typeof SYSTEMATIC_PARTS)[number];
/** A systematic review that is being made, or one of the project at one of its parts. */
export type SystematicPlace =
  { readonly id: "new" } | { readonly id: string; readonly part: SystematicPart };
/** The page of a systematic review: its id and its part travel in the address, so a reload opens the same place. */
export const systematicHref = (id: string, part: SystematicPart = "screening"): string =>
  `${HREF.systematic}/${id}${part === "screening" ? "" : `/${part}`}`;
export function systematicPlace(hash: string): SystematicPlace | undefined {
  const [, id, part = "screening"] =
    /^#\/library\/systematic\/(new|V-\d{4,})(?:\/([a-z]+))?$/.exec(hash) ?? [];
  if (id === undefined) return undefined;
  if (id === "new") return part === "screening" ? { id } : undefined;
  const known = SYSTEMATIC_PARTS.find((one) => one === part);
  return known && { id, part: known };
}

/** The page of one review by a panel: its id travels in the address, so a reload opens the same review. */
export const reviewHref = (id: string): string => `${HREF.agent}/review/${id}`;
export const reviewTarget = (hash: string): string | undefined =>
  /^#\/agent\/review\/([\w-]+)$/.exec(hash)?.[1];

/** A search whose results Discover can show again: the records of the project, by what made them. */
export const DISCOVER_SHOWN = ["run", "session", "expansion", "citations", "saved"] as const;
export interface DiscoverShown {
  readonly kind: (typeof DISCOVER_SHOWN)[number];
  readonly id: string;
}
export type DiscoverPlace =
  | { readonly page: "question"; readonly options?: true }
  | { readonly page: "works" }
  /** `query`: one of the searches the agent wrote last, by its number. */
  | { readonly page: "build"; readonly query?: number }
  /** Without `shown`: the search that is running, else the newest one. */
  | { readonly page: "results"; readonly shown?: DiscoverShown };

/**
 * Where in Discover an address is (ADR-0074): one of the three ways to start, or the results of a search. The addresses
 * of the four earlier modes still open what they opened.
 */
export function discoverPlace(hash: string): DiscoverPlace | undefined {
  const [, kind, id] = /^#\/discover\/results\/([a-z]+)\/([^/]+)$/.exec(hash) ?? [];
  if (kind !== undefined && id !== undefined) {
    const known = DISCOVER_SHOWN.find((item) => item === kind);
    return known && { page: "results", shown: { kind: known, id: decodeURIComponent(id) } };
  }
  const [found, page = "ask", query] = /^#\/discover(?:\/([a-z]+)(?:-(\d+))?)?$/.exec(hash) ?? [];
  if (found === undefined) return undefined;
  if (query !== undefined) return page === "build" ? { page, query: Number(query) } : undefined;
  switch (page) {
    case "ask":
      return { page: "question" };
    case "options":
      return { page: "question", options: true };
    case "works":
    case "sources":
    case "citations":
      return { page: "works" };
    case "build":
      return { page };
    case "results":
    case "details":
      return { page: "results" };
    default:
      return undefined;
  }
}
export const discoverHref = (page: "question" | "works" | "build" | "results"): string =>
  page === "question" ? HREF.discover : `${HREF.discover}/${page}`;
export const resultsHref = ({ kind, id }: DiscoverShown): string =>
  `${discoverHref("results")}/${kind}/${encodeURIComponent(id)}`;

/** An unknown hash, such as the browser mode's `#token=…`, shows the files of the project. */
export function parseRoute(hash: string): Route {
  // The reader's target travels in the hash (pdf/target.ts), so a reload reopens the same PDF.
  if (/^#\/reader(\?.*)?$/.test(hash)) return "reader";
  // So do the note and the map that are open.
  if (/^#\/notes(\?.*)?$/.test(hash)) return "notes";
  if (/^#\/map(\?.*)?$/.test(hash)) return "map";
  if (discoverPlace(hash) !== undefined) return "discover";
  // Earlier names of two places of Settings, still found in links a person kept.
  if (hash === "#/settings/providers") return "settings-models";
  if (hash === "#/settings/tools") return "settings-notebooks";
  if (themeTarget(hash) !== undefined) return "theme";
  if (reviewTarget(hash) !== undefined) return "agent";
  if (systematicPlace(hash) !== undefined) return "systematic";
  // A place of a Settings page, or a question it opens with: "#/settings/permissions/isolate".
  const [page] = /^#\/settings\/[a-z]+(?=\/)/.exec(hash) ?? [hash];
  const known = (Object.keys(HREF) as Route[]).find((route) => HREF[route] === page);
  // With no place asked for, a project opens in its files.
  return known ?? (hash.startsWith("#/library/") ? "library" : "files");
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

export const useHash = (): string => useSyncExternalStore(subscribe, () => window.location.hash);
export const useReviewTarget = (): string | undefined => reviewTarget(useHash());
export const useRoute = (): Route => parseRoute(useHash());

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
/** A link that says "Import a folder…" asks for the folder, as the menus do. */
export const onImportLink = (event: { preventDefault(): void }): void => {
  event.preventDefault();
  goImport();
};
export const takeImportAsked = (): { folder: string } | undefined => {
  const asked = importAsked;
  importAsked = undefined;
  return asked;
};

/** The file the Manuscripts entry opens in Files: the project's main manuscript, else the first that LaTeX builds, else the first `.tex`. */
export const mainManuscript = (list: {
  files: readonly { path: string; document?: true | undefined }[];
  main?: string | undefined;
}): string | undefined =>
  list.main ?? (list.files.find((file) => file.document) ?? list.files[0])?.path;

/**
 * The file another view asks Files to open (the Manuscripts entry opens the project's main manuscript). Like the import
 * folder, it travels here because the route is a bare hash; Files takes it when it opens.
 */
export interface PendingFile {
  readonly path: string;
  /** What a manuscript is asked to put in as it opens. */
  readonly insert?: Insertable | undefined;
}
let pendingFile: PendingFile | undefined;
export const goFile = (path: string | undefined, insert?: Insertable): void => {
  pendingFile = path === undefined ? undefined : { path, insert };
  if (parseRoute(window.location.hash) === "files")
    window.dispatchEvent(new Event("kinquiria-file"));
  else go("files");
};
export const takePendingFile = (): PendingFile | undefined => {
  const file = pendingFile;
  pendingFile = undefined;
  return file;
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
 * decision 2). Together they are the first concept of the search. It travels here for the same reason as the import folder.
 */
export interface BuildTerm {
  readonly name: string;
  readonly kind: "concept" | "keyword" | "theme";
  /** The synonyms: a preferred term's other forms, and those of the keywords of a theme. */
  readonly labels?: readonly string[];
  /** The keywords a theme searches: its own and those of the themes below it. */
  readonly members?: readonly string[];
}
/** A word Discover asks the Keywords page to add to the vocabulary; that page takes it when it opens. */
let pendingKeyword: string | undefined;
export const goNewKeyword = (word: string): void => {
  pendingKeyword = word;
  go("keywords");
};
export const takePendingKeyword = (): string | undefined => {
  const word = pendingKeyword;
  pendingKeyword = undefined;
  return word;
};
let pendingBuild: readonly BuildTerm[] | undefined;
export const goBuild = (terms: readonly BuildTerm[]): void => {
  pendingBuild = terms;
  window.location.hash = discoverHref("build");
};
export const takePendingBuild = (): readonly BuildTerm[] | undefined => {
  const terms = pendingBuild;
  pendingBuild = undefined;
  return terms;
};
/** A question Discover opens with, written by another place; that page takes it when it opens. */
let pendingQuestion: string | undefined;
export const goQuestion = (text: string): void => {
  pendingQuestion = text;
  window.location.hash = discoverHref("question");
};
export const takePendingQuestion = (): string | undefined => {
  const text = pendingQuestion;
  pendingQuestion = undefined;
  return text;
};
/** An open problem whose stating works Discover starts from, to find what cites them (ADR-0017). */
export interface FromProblem {
  readonly id: string;
  readonly text: string;
  readonly libraryId: string;
}
let pendingProblem: FromProblem | undefined;
export const goCiting = (problem: FromProblem): void => {
  pendingProblem = problem;
  window.location.hash = discoverHref("works");
};
export const takePendingProblem = (): FromProblem | undefined => {
  const problem = pendingProblem;
  pendingProblem = undefined;
  return problem;
};
/** A question for the agent, written in the search box: a new session opens with it in its box, ready to be sent. */
let pendingAsk: string | undefined;
export const goAsk = (text: string): void => {
  pendingAsk = text;
  go("agent");
  // The Agent page may be the one that is open: it takes the question now.
  window.dispatchEvent(new Event("kinquiria-ask"));
};
export const takePendingAsk = (): string | undefined => {
  const text = pendingAsk;
  pendingAsk = undefined;
  return text;
};
/** Asks for a notebook from another place; the workbench, which keeps the open ones, opens it in Analysis. */
export const goNotebook = (path: string): void => {
  window.dispatchEvent(new CustomEvent("kinquiria-notebook", { detail: path }));
};

/** Pending cross-view handoffs are workspace-local, never carried into another project. */
export const resetProjectNavigation = (): void => {
  importAsked = undefined;
  newFileAsked = false;
  pendingFile = undefined;
  pendingReference = undefined;
  pendingClaim = undefined;
  pendingBuild = undefined;
  pendingQuestion = undefined;
  pendingAsk = undefined;
  pendingKeyword = undefined;
};

/**
 * The reference another view asks the Library to open. Like the import folder, it travels here
 * because the route is a bare hash; the Library takes it when it opens.
 */
let pendingReference: string | undefined;
export const goReference = (qualifiedRef: string, review = false): void => {
  pendingReference = qualifiedRef;
  pendingReview = review;
  if (parseRoute(window.location.hash) === "library")
    window.dispatchEvent(new Event("kinquiria-reference"));
  else go("library");
};
/** Whether the reference asked for has something to decide, which the dock shows first. */
let pendingReview = false;
export const takePendingReview = (): boolean => {
  const review = pendingReview;
  pendingReview = false;
  return review;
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
  if (parseRoute(window.location.hash) === "ledger")
    window.dispatchEvent(new Event("kinquiria-claim"));
  else go("ledger");
};
/** A theorem that a new claim is begun from; Claims takes it when it opens. */
export interface ProofPlace {
  readonly path: string;
  readonly name: string;
}
let pendingProof: ProofPlace | undefined;
export const goNewClaim = (proof: ProofPlace): void => {
  pendingProof = proof;
  go("ledger");
};
export const takePendingProof = (): ProofPlace | undefined => {
  const proof = pendingProof;
  pendingProof = undefined;
  return proof;
};
/** In the place of a claim: the open problems, those the agent proposed, or those of a theme (its key follows). */
export const PROPOSED_PROBLEMS = "proposed";
export const OPEN_PROBLEMS = "problems";
export const PROBLEMS_OF = "theme=";
export const takePendingClaim = (): string | undefined => {
  const id = pendingClaim;
  pendingClaim = undefined;
  return id;
};
