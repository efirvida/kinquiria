import { normalize } from "node:path";
import { slashed } from "@kinquiria/core/slashes";

/** What a path of the project is called after `files.rename` moved a file or a folder. */
export function pathAfter({ from, to }: { readonly from: string; readonly to: string }) {
  const clean = (path: string) => slashed(normalize(path)).replace(/\/$/, "");
  const [old, next] = [clean(from), clean(to)];
  return (path: string): string =>
    path === old || path.startsWith(`${old}/`) ? next + path.slice(old.length) : path;
}
