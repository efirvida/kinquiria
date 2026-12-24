import type {
  CitationCountsTask,
  DoiLookupTask,
  EnrichmentTask,
  FolderImportTask,
  FullTextsTask,
  Methods,
  RetractionTask,
} from "@kinquiria/workbench-server/protocol";

/** A folder import; the Import view shows only these. */
export type Task = FolderImportTask;
export type { CitationCountsTask, DoiLookupTask, EnrichmentTask, FullTextsTask, RetractionTask };
export type Libraries = Methods["library.libraries"]["result"];
export type Location = Libraries["path"][number];
export type SourceRow = Methods["library.sources"]["result"]["rows"][number];
export type SourceDetail = Methods["library.source"]["result"];
/** A document waiting in the imports inbox (`imports.list`): one row per document, waiting or promoted. */
export type InboxRow = Methods["imports.list"]["result"]["documents"][number];
export type Share = NonNullable<NonNullable<Location["policy"]>["share"]>;
export type Searchable = SourceRow["searchable"];

/** The scope name when no single library is selected and the path holds several. */
export const ALL_LIBRARIES = "All libraries in the path";

export const SHARES: readonly Share[] = ["never", "group", "user", "public"];

/** A library shows under its name; an unnamed one under its id. */
export const nameOf = (location: Pick<Location, "id" | "name">): string =>
  location.name === undefined || location.name === "" ? location.id : location.name;

export const isReadOnly = (location: Location): boolean => location.policy?.read_only === true;

/** What the import may write to: readable, and not marked read-only in the path. */
export const isWritable = (location: Location): boolean =>
  location.status === "ok" && !isReadOnly(location);

const PROVIDERS: Record<string, string> = {
  crossref: "Crossref",
  openalex: "OpenAlex",
  datacite: "DataCite",
  pubmed: "PubMed",
  europepmc: "Europe PMC",
  arxiv: "arXiv",
  unpaywall: "Unpaywall",
  semanticscholar: "Semantic Scholar",
  core: "CORE",
};
/** A source as it calls itself; an unknown one keeps its id. */
export const providerName = (id: string): string => PROVIDERS[id.toLowerCase()] ?? id;
