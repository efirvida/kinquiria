import type { Methods } from "@kinquiria/workbench-server/protocol";

export type ManuscriptFile = Methods["manuscript.list"]["result"]["files"][number];
export type OutlineItem = Methods["manuscript.read"]["result"]["outline"][number];
export type Proposal = Methods["manuscript.proposals"]["result"]["proposals"][number];
export type Decision = Methods["manuscript.decide"]["params"]["decision"];

/** The file as the server last gave it: `text` is exactly the bytes on disk. */
export interface Loaded {
  path: string;
  text: string;
  revision: string;
  outline: readonly OutlineItem[];
}

/** A LaTeX source: the file the editor reads as TeX. */
export const isTex = (path: string): boolean => /\.tex$/i.test(path);

export const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
