import { baseName, dirName } from "./paths.ts";

/**
 * The folder said beside the name of a tab, as in VS Code: only where two open files have the same name. It is the end of the
 * path, as short as tells one from the other. A file of the project's own folder has none to say.
 */
export function tabFrom(paths: readonly string[]): ReadonlyMap<string, string> {
  const all = [...new Set(paths)];
  const said = new Map<string, string>();
  for (const name of new Set(all.map(baseName))) {
    const group = all.filter((path) => baseName(path) === name);
    if (group.length < 2) continue;
    for (const path of group) {
      const folders = dirName(path).split("/").filter(Boolean);
      const end = (length: number) => folders.slice(-length).join("/");
      const others = group.filter((one) => one !== path).map((one) => `/${dirName(one)}`);
      let length = 1;
      while (length < folders.length && others.some((one) => one.endsWith(`/${end(length)}`)))
        length++;
      if (folders.length > 0) said.set(path, end(length));
    }
  }
  return said;
}
