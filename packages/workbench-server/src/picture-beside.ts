/** A picture kept beside a file of the project: a view of it that its viewer draws, or one that is pasted in a text. */
import { writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { domainAsync, refusal } from "./errors.js";
import { errno } from "./file-io.js";
import type { Methods } from "./methods.js";
import { confineToProject } from "./project-path.js";

const MOST_MB = 32;
/** What the bytes are says how the file is called, whatever the program that gave them said. */
const KINDS: readonly (readonly [extension: string, begins: RegExp])[] = [
  ["png", /^\x89PNG\r\n/],
  ["jpg", /^\xff\xd8\xff/],
  ["gif", /^GIF8[79]a/],
  ["webp", /^RIFF[\s\S]{4}WEBP/],
];

export const pictureBeside = (
  projectDir: string,
  { path, picture, name }: Methods["files.picture"]["params"],
): Promise<Methods["files.picture"]["result"]> =>
  domainAsync(async () => {
    const { target } = confineToProject(projectDir, path, "files");
    const bytes = Buffer.from(picture, "base64");
    const start = bytes.toString("latin1", 0, 16);
    const extension = KINDS.find(([, begins]) => begins.test(start))?.[0];
    if (extension === undefined)
      throw refusal("rejected", "Only a PNG, JPEG, GIF or WebP picture can be put here.");
    if (bytes.length > MOST_MB * 1024 * 1024)
      throw refusal("rejected", "The picture is too large: it can have up to {most} MB.", {
        most: MOST_MB,
      });
    const stem = path.replace(/[^/]+$/, (own) =>
      name === undefined ? own.replace(/\.[^.]+$/, "") : basename(name),
    );
    for (let n = 1; ; n++) {
      const free = `${stem}${n === 1 ? "" : `-${n}`}.${extension}`;
      try {
        writeFileSync(join(dirname(target), basename(free)), bytes, { flag: "wx" });
        return { path: free };
      } catch (error) {
        if (errno(error) !== "EEXIST" || n > 999) throw error;
      }
    }
  });
