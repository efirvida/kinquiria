/** The tab of a check is beside the tabs of files, and is named by its manuscript: no file of a project starts with a slash. */
const PREFIX = "/check/";

/** The tab of the check of a manuscript. */
export const checkTab = (path: string): string => `${PREFIX}${path}`;
/** The manuscript a tab is the check of; `undefined` for the tab of a file. */
export const checkedBy = (tab: string | undefined): string | undefined =>
  tab?.startsWith(PREFIX) ? tab.slice(PREFIX.length) : undefined;
