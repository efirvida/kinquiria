import { follow } from "./newEntry.ts";

/** The order in which the open files were read, and the ones closed, for Ctrl+Tab and Ctrl+Shift+T (ADR-0109). */
export interface TabHistory {
  /** The person reads this file now. */
  saw(path: string): void;
  /** The person closed its tab. */
  closed(path: string): void;
  /** It is no longer in the project. */
  gone(path: string): void;
  /** A file or a folder has another name or another place. */
  moved(from: string, to: string): void;
  /** These tabs, the one read last first. */
  latest(tabs: readonly string[]): readonly string[];
  /** The tab closed last that is not open, which is taken out of the list. */
  reopen(open: readonly string[]): string | undefined;
}

export function createTabHistory(): TabHistory {
  let seen: readonly string[] = [];
  let shut: readonly string[] = [];
  const without = (paths: readonly string[], path: string) => paths.filter((one) => one !== path);
  return {
    saw: (path) => {
      seen = [path, ...without(seen, path)];
    },
    closed: (path) => {
      shut = [path, ...without(shut, path)].slice(0, 50);
    },
    gone: (path) => {
      const left = (one: string) => one !== path && !one.startsWith(`${path}/`);
      seen = seen.filter(left);
      shut = shut.filter(left);
    },
    moved: (from, to) => {
      seen = seen.map((path) => follow(path, from, to));
      shut = shut.map((path) => follow(path, from, to));
    },
    latest: (tabs) => [
      ...seen.filter((path) => tabs.includes(path)),
      ...tabs.filter((path) => !seen.includes(path)),
    ],
    reopen: (open) => {
      const path = shut.find((one) => !open.includes(one));
      shut = path === undefined ? [] : without(shut, path);
      return path;
    },
  };
}
