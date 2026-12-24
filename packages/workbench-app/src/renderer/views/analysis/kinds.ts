/** What Analysis opens (ADR-0073 decision 1): a script or a notebook, told by the name of the file. */
export type DocumentKind = "script" | "notebook";
export const kindOf = (path: string): DocumentKind => (/\.py$/i.test(path) ? "script" : "notebook");
