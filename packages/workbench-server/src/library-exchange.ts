/**
 * A whole library as one `.kqlibrary` file (ADR-0112 decision 6): what it would hold, making it where the person says, and
 * opening the one that somebody sent as a library of theirs. The file is a .zip; what is in it is `library-file.ts`'s.
 */
import { existsSync } from "node:fs";
import { link, mkdir, mkdtemp, rename, rm, stat, statfs, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { listConcepts, listKeywordAssertions, readTaxonomy } from "@kinquiria/harness";
import {
  createLibrary,
  type LibraryFileHeader,
  LibraryFileProblem,
  libraryContents,
  packLibrary,
  readLibraryHeader,
  unpackLibrary,
} from "@kinquiria/library";
import { refusal } from "./errors.js";
import type { LibraryServiceOptions } from "./library-common.js";
import type { LibraryShelves } from "./library-shelves.js";
import { Refused } from "./managed-tool.js";
import { extractZip, TooLarge } from "./managed-tool-archive.js";
import type { Methods } from "./methods.js";
import { documentsFolder } from "./person-folders.js";
import { fitsInZip, writeZip } from "./zip-file.js";

export const LIBRARY_EXTENSION = "kqlibrary";
/** The one folder of the file. */
const INSIDE = "library";
const HEADER_LIMITS = { maxBytes: 64 * 1024, maxEntries: 1 };
/** What the largest library takes once it is open: more than any that was seen, and less than a disk. */
const MAX_OPEN_BYTES = 16 * 1024 ** 3;
const MAX_ENTRIES = 0xffff;

export function createLibraryExchange(options: LibraryServiceOptions, shelves: LibraryShelves) {
  /** One at a time: making or opening. */
  let live: AbortController | undefined;
  async function alone<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (live !== undefined)
      throw refusal("rejected", "Another library is being exported or opened. Wait until it ends.");
    const own = new AbortController();
    live = own;
    try {
      return await work(own.signal);
    } catch (error) {
      if (own.signal.aborted) throw refusal("cancelled", "It was stopped, and nothing was kept.");
      throw error;
    } finally {
      live = undefined;
    }
  }

  const noRoom = () => refusal("rejected", "There is not enough space on the disk.");
  const notOne = () => refusal("rejected", "This is not an exported library, or it is damaged.");
  /** What a file of somebody else has wrong, said as one of two things. */
  async function theirs<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof LibraryFileProblem && error.message === "later version")
        throw refusal(
          "rejected",
          "This library was exported by a later version of the application.",
        );
      const { code, path } = error as NodeJS.ErrnoException;
      if (code === "ENOENT") throw refusal("not_found", "This file is not there.");
      if (code === "ENOSPC") throw noRoom();
      if (code === "EACCES" || code === "EPERM" || code === "EROFS")
        throw path?.startsWith(resolve(options.libraryHome))
          ? refusal("rejected", "Nothing can be written in the folder of your libraries.")
          : refusal("rejected", "This file cannot be read.");
      if (error instanceof LibraryFileProblem || error instanceof Refused || code !== undefined)
        throw notOne();
      throw error;
    }
  }
  const fileOf = async (path: string): Promise<string> => {
    const file = resolve(options.projectDir, path);
    if ((await stat(file)).isFile()) return file;
    throw new LibraryFileProblem("not a file");
  };

  async function headerOf(file: string, signal: AbortSignal): Promise<LibraryFileHeader> {
    const folder = await mkdtemp(join(tmpdir(), "kq-library-"));
    try {
      await extractZip(
        file,
        folder,
        HEADER_LIMITS,
        signal,
        (name) => name === `${INSIDE}/library.json`,
      );
      return await readLibraryHeader(join(folder, INSIDE));
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  /** Puts a finished file in the folder under a name that nothing has: what is there is never written over. */
  async function place(made: string, folder: string, name: string): Promise<string> {
    for (let n = 1; ; n++) {
      const target = join(folder, `${name}${n === 1 ? "" : ` (${n})`}.${LIBRARY_EXTENSION}`);
      try {
        await link(made, target);
        await unlink(made);
        return target;
      } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        if (code === "EEXIST") continue;
        // A disk without links (exFAT): the name is looked at, and then taken.
        if (await stat(target).catch(() => undefined)) continue;
        await rename(made, target);
        return target;
      }
    }
  }

  return {
    async contents({
      libraryId,
    }: Methods["library.file.read"]["params"]): Promise<Methods["library.file.read"]["result"]> {
      const { root } = shelves.usable(libraryId);
      return { ...(await libraryContents(root)), folder: await documentsFolder() };
    },

    make: ({
      libraryId,
      folder,
      articles,
    }: Methods["library.file.make"]["params"]): Promise<Methods["library.file.make"]["result"]> =>
      alone(async (signal) => {
        const location = shelves.usable(libraryId);
        if (!isAbsolute(folder) || !(await stat(folder).catch(() => undefined))?.isDirectory())
          throw refusal("not_found", "This folder is not there.");
        const work = await mkdtemp(join(tmpdir(), "kq-library-"));
        const at = options.now();
        const name = location.name ?? location.id;
        let part: string | undefined;
        try {
          const { header, files } = await packLibrary({
            root: location.root,
            to: work,
            id: location.id,
            name,
            at: at.toISOString(),
            articles,
            signal,
          });
          const sizes = await Promise.all(
            files.map(async ({ path, from }) => ({
              path: `${INSIDE}/${path}`,
              bytes: (await stat(from ?? join(work, path))).size,
            })),
          );
          if (!fitsInZip(sizes))
            throw refusal(
              "rejected",
              "With these articles it does not fit in one file. Export it without them.",
            );
          const needs = sizes.reduce((sum, { bytes }) => sum + bytes, 0);
          const disk = await statfs(folder);
          if (disk.bavail * disk.bsize < needs) throw noRoom();
          part = join(folder, `.${location.id}-${process.pid}-${at.getTime()}.part`);
          await writeZip(
            part,
            work,
            files.map(({ path }) => path),
            {
              inside: INSIDE,
              at,
              signal,
              from: new Map(files.flatMap(({ path, from }) => (from ? [[path, from]] : []))),
            },
          );
          const { size } = await stat(part);
          const path = await place(part, folder, shelves.slugOf(name));
          part = undefined;
          return { path, bytes: size, references: header.references, articles: header.articles };
        } catch (error) {
          const { code } = error as NodeJS.ErrnoException;
          if (code === "EACCES" || code === "EPERM" || code === "EROFS")
            throw refusal("rejected", "Nothing can be written in this folder.");
          if (code === "ENOSPC") throw noRoom();
          throw error;
        } finally {
          await rm(work, { recursive: true, force: true });
          if (part !== undefined) await rm(part, { force: true });
        }
      }),

    /** What a file is, before it is opened. Nothing is kept. */
    look: ({
      file,
    }: Methods["library.file.look"]["params"]): Promise<Methods["library.file.look"]["result"]> =>
      theirs(async () => {
        const header = await headerOf(await fileOf(file), new AbortController().signal);
        return {
          name: header.name,
          references: header.references,
          articles: header.articles,
          known: shelves.freshId(header.id) !== header.id,
        };
      }),

    /**
     * Makes a library of it in the home of libraries. It keeps its id, so that a work that was shared too finds its
     * references, unless this person has one with that id.
     */
    open: ({
      file,
    }: Methods["library.file.open"]["params"]): Promise<Methods["library.file.open"]["result"]> =>
      alone((signal) =>
        theirs(async () => {
          const from = await fileOf(file);
          const header = await headerOf(from, signal);
          const home = resolve(options.libraryHome);
          await mkdir(home, { recursive: true });
          const work = await mkdtemp(join(home, ".opening-"));
          try {
            const disk = await statfs(home);
            // It is on the disk twice until it is ready.
            const room = Math.floor((disk.bavail * disk.bsize) / 2);
            await extractZip(
              from,
              join(work, "file"),
              { maxBytes: Math.min(MAX_OPEN_BYTES, room), maxEntries: MAX_ENTRIES },
              signal,
            ).catch((error: unknown) => {
              throw error instanceof TooLarge && room < MAX_OPEN_BYTES ? noRoom() : error;
            });
            const made = join(work, "made");
            const id = shelves.freshId(header.id);
            await unpackLibrary(
              join(work, "file", INSIDE),
              made,
              { from: header.id, to: id },
              signal,
            );
            try {
              for (const read of [readTaxonomy, listConcepts, listKeywordAssertions]) read(made);
            } catch {
              throw notOne();
            }
            const again = id === header.id ? undefined : /-(\d+)$/.exec(id)?.[1];
            const name = again === undefined ? header.name : `${header.name} (${again})`;
            createLibrary({ root: made, id, name, ts: options.now().toISOString() });
            const root = join(home, id);
            await rename(made, root).catch((error: NodeJS.ErrnoException) => {
              // Another window opened the same file at the same time.
              if (existsSync(root))
                throw refusal(
                  "rejected",
                  "Another library took its name meanwhile. Open it again.",
                );
              throw error;
            });
            options.changed(id);
            return { id, name, root };
          } finally {
            await rm(work, { recursive: true, force: true });
          }
        }),
      ),

    stop(): Record<string, never> {
      live?.abort();
      return {};
    },
  };
}
