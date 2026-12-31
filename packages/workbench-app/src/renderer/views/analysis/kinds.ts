/** What Analysis opens (ADR-0073 decision 1): a script or a notebook, told by the name of the file. */
export type DocumentKind = "script" | "notebook";
export const isScript = (path: string): boolean => /\.py$/i.test(path);
export const kindOf = (path: string): DocumentKind => (isScript(path) ? "script" : "notebook");

/** The name that a person writes for it, with the ending that says what it is: without it, it would not be in this list any more. */
export const withKindOf = (path: string, name: string): string => {
  const ending = /\.(?:py|ipynb)$/i;
  const own = ending.exec(path)?.[0] ?? "";
  return name === "" || name.toLowerCase().endsWith(own.toLowerCase())
    ? name
    : name.replace(ending, "") + own;
};

/** A folder has files of every kind, and only this one is opened in cells. */
export const isNotebook = (path: string): boolean => /\.ipynb$/i.test(path);
