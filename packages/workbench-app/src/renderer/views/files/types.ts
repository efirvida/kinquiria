import type { Methods } from "@kinquiria/workbench-server/protocol";

export type Entry = Methods["files.tree"]["result"]["entries"][number];
export type Vcs = Methods["files.tree"]["result"]["vcs"];

export { baseName, dirName, formatBytes } from "../../ui/paths";
