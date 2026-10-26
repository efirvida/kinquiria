import type { Methods } from "@gentle-science/workbench-server/protocol";

export type Entry = Methods["files.tree"]["result"]["entries"][number];
export type Vcs = Methods["files.tree"]["result"]["vcs"];
export type Content = Methods["files.read"]["result"];
export type CsvContent = Extract<Content, { kind: "csv" }>;
export type ColumnSummary = CsvContent["summary"][number];

export const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
/** The parent dir of a project path; the project root is the empty string. */
export const dirName = (path: string): string =>
  path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";

const UNITS = ["B", "kB", "MB", "GB"] as const;
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${UNITS[unit]}`;
}
