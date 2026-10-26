import type { Methods } from "@gentle-science/workbench-server/protocol";

export type Provider = Methods["discover.providers"]["result"]["providers"][number];
export type Parsed = Methods["discover.parse"]["result"];
export type Search = Methods["discover.search"]["result"];
export type Outcome = Search["perProvider"][number];
export type Found = Search["results"][number];
export type Report = Methods["library.importFile"]["result"];

export type SearchState =
  | { state: "idle" }
  | { state: "running" }
  | { state: "done"; result: Search }
  | { state: "failed"; error: string };

export type ImportState =
  | { state: "idle" }
  | { state: "running" }
  | { state: "done"; report: Report; file: string; libraryId: string; ts: string }
  | { state: "failed"; error: string };

/** Said wherever an import has nowhere to go. */
export const NO_LIBRARY =
  "No writable library in this project's path. Add or create one in Libraries";
