import type {
  FolderImportTask,
  FullTextsTask,
  Methods,
} from "@gentle-science/workbench-server/protocol";

/** A folder import; the Import view shows only these. */
export type Task = FolderImportTask;
export type { FullTextsTask };
export type Libraries = Methods["library.libraries"]["result"];
export type Location = Libraries["path"][number];
export type SourceRow = Methods["library.sources"]["result"]["rows"][number];
export type SourceDetail = Methods["library.source"]["result"];
export type SameWorkGroup = Methods["library.sameWork"]["result"]["groups"][number];
export type Share = NonNullable<NonNullable<Location["policy"]>["share"]>;
export type Searchable = SourceRow["searchable"];

export const SHARES: readonly Share[] = ["never", "group", "user", "public"];

/** A library shows under its name; an unnamed one under its id. */
export const nameOf = (location: Pick<Location, "id" | "name">): string =>
  location.name === undefined || location.name === "" ? location.id : location.name;

export const isReadOnly = (location: Location): boolean => location.policy?.read_only === true;

/** What the import may write to: readable, and not marked read-only in the path. */
export const isWritable = (location: Location): boolean =>
  location.status === "ok" && !isReadOnly(location);
