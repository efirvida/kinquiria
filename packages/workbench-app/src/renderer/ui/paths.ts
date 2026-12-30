export const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
/** The parent dir of a project path; the project root is the empty string. */
export const dirName = (path: string): string =>
  path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";

/** An address as it is read; one with a `%` that means nothing is read as it is written. */
const decoded = (address: string): string => {
  try {
    return decodeURI(address);
  } catch {
    return address;
  }
};

/** The project path that an address written in a file names, or nothing for one outside the project. */
export function pathFrom(file: string, address: string): string | undefined {
  if (/^([a-z][a-z0-9+.-]*:|\/)/i.test(address)) return undefined;
  const parts = dirName(file) === "" ? [] : dirName(file).split("/");
  for (const part of decoded(address.split(/[?#]/)[0] ?? "").split("/")) {
    if (part === "..") {
      if (parts.pop() === undefined) return undefined;
    } else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
}

/** The line that an address names after `#L`; without one the file opens as it always does. */
export function lineOf(address: string): number | undefined {
  const line = /#L(\d+)$/.exec(address)?.[1];
  return line === undefined ? undefined : Number(line);
}

/** How a file is written in another that is in `folder`: the address that goes from there to it. */
export function pathBetween(folder: string, path: string): string {
  const from = folder === "" ? [] : folder.split("/");
  const to = path.split("/");
  let same = 0;
  while (same < from.length && same < to.length - 1 && from[same] === to[same]) same++;
  return [...from.slice(same).map(() => ".."), ...to.slice(same)].join("/");
}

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
