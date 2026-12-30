/** A view of a file of the project, drawn by its viewer, kept as a picture beside it. */
import { writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { domainAsync, InvalidParams } from "./errors.js";
import { errno } from "./file-io.js";
import type { Methods } from "./methods.js";
import { confineToProject } from "./project-path.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MOST_PICTURE = 32 * 1024 * 1024;

export const pictureBeside = (
  projectDir: string,
  { path, png }: Methods["files.picture"]["params"],
): Promise<Methods["files.picture"]["result"]> =>
  domainAsync(async () => {
    const { target } = confineToProject(projectDir, path, "files");
    const bytes = Buffer.from(png, "base64");
    if (bytes.length > MOST_PICTURE || !bytes.subarray(0, PNG.length).equals(PNG))
      throw new InvalidParams("params.png: expected a PNG");
    const stem = path.replace(/\.[^./]+$/, "");
    for (let n = 1; ; n++) {
      const name = `${stem}${n === 1 ? "" : `-${n}`}.png`;
      try {
        writeFileSync(join(dirname(target), basename(name)), bytes, { flag: "wx" });
        return { path: name };
      } catch (error) {
        if (errno(error) !== "EEXIST" || n > 999) throw error;
      }
    }
  });
