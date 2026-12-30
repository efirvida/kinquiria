/** Beside the tabs of the files there are tabs of pages about a file. No file of a project starts with a slash. */
const CHECK = "/check/";
const VERSION = "/version/";

/** The tab of the check of a manuscript. */
export const checkTab = (path: string): string => `${CHECK}${path}`;
/** The manuscript a tab is the check of; `undefined` for any other tab. */
export const checkedBy = (tab: string | undefined): string | undefined =>
  tab?.startsWith(CHECK) ? tab.slice(CHECK.length) : undefined;

/** A file as it was: which of its versions, and when that was. */
export interface OldText {
  readonly path: string;
  readonly id: string;
  readonly at: string;
  /** The name it has, when somebody gave it one. */
  readonly name?: string;
}
export const versionTab = ({ path, id, at, name }: OldText): string =>
  `${VERSION}${id}/${at}${name === undefined ? "" : `~${encodeURIComponent(name)}`}/${path}`;
/** The version a tab shows; `undefined` for any other tab. */
export function versionIn(tab: string | undefined): OldText | undefined {
  if (!tab?.startsWith(VERSION)) return undefined;
  const [id = "", moment = "", ...path] = tab.slice(VERSION.length).split("/");
  const [at = "", name] = moment.split("~");
  return {
    ...{ id, at, path: path.join("/") },
    ...(name === undefined ? {} : { name: decodeURIComponent(name) }),
  };
}

/** The file a tab is about, whether it shows the file or a page about it. */
export const fileOf = (tab: string): string => checkedBy(tab) ?? versionIn(tab)?.path ?? tab;
export const isFileTab = (tab: string): boolean => fileOf(tab) === tab;
/** The same tab, about the file with another path. */
export function aboutFile(tab: string, path: string): string {
  const version = versionIn(tab);
  if (version !== undefined) return versionTab({ ...version, path });
  return checkedBy(tab) === undefined ? path : checkTab(path);
}
