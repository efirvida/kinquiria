/**
 * Whether the files of a data package are as they were when it was made (ADR-0106). The package was written by somebody
 * else, so each path is confined to the project and to the folder of the package before anything is looked at.
 */
import { readFile, stat } from "node:fs/promises";
import { type CrateFile, parseCrate } from "@kinquiria/formats";
import { domainAsync, refusal } from "./errors.js";
import { errno, sha256OfFile } from "./file-io.js";
import type { Methods } from "./methods.js";
import { confineToProject } from "./project-path.js";

/** The most that is read for one answer. A file that does not fit is only looked at by its size. */
const MOST_READ = 8 * 1024 ** 3;
const MOST_DESCRIPTION = 64 * 1024 ** 2;

type Answer = Methods["crate.check"]["result"];
type State = Answer["files"][number]["state"];
type Inside = CrateFile & { readonly path: string };

const isGone = (code: string | undefined) =>
  code === "ENOENT" || code === "ENOTDIR" || code === "not_found";

export const checkCrate = (projectDir: string, path: string): Promise<Answer> =>
  domainAsync(async () => {
    const { target, rel } = confineToProject(projectDir, path, "files");
    const found = await stat(target).catch(() => undefined);
    if (!found?.isFile()) throw refusal("not_found", "not found");
    if (found.size > MOST_DESCRIPTION)
      throw refusal("rejected", "This package is too large to be read here.");
    const crate = parseCrate(await readFile(target, "utf8"));
    if ("problem" in crate)
      throw refusal("rejected", "This is not a data package that can be read.");
    const folder = rel.slice(0, rel.lastIndexOf("/") + 1);
    let left = MOST_READ;

    const stateOf = async (file: Inside): Promise<State> => {
      try {
        const place = confineToProject(projectDir, `${folder}${file.path}`, "files");
        // A link inside the package may lead to another folder of the project: that is not a file of the package.
        if (!place.rel.startsWith(folder)) return "unknown";
        const now = await stat(place.target);
        if (file.folder === true) return now.isDirectory() ? "same" : "missing";
        if (!now.isFile()) return "missing";
        if (file.bytes !== undefined && file.bytes !== now.size) return "changed";
        if (file.sha256 === undefined || now.size > left) return "unknown";
        left -= now.size;
        return (await sha256OfFile(place.target)) === `sha256:${file.sha256}` ? "same" : "changed";
      } catch (error) {
        return isGone(errno(error)) ? "missing" : "unknown";
      }
    };

    const files: { path: string; state: State }[] = [];
    for (const file of crate.files)
      if (file.path !== undefined)
        files.push({ path: file.path, state: await stateOf({ ...file, path: file.path }) });
    return { files };
  });
