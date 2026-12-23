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
  return `${unit === 0 ? value : value.toFixed(1).replace(".0", "")} ${UNITS[unit]}`;
}

/** A folder of this computer as a person reads it: the home folder is `~`. */
export const shortPath = (path: string, home: string | undefined): string =>
  home !== undefined && (path === home || path.startsWith(`${home}/`))
    ? `~${path.slice(home.length)}`
    : path;
