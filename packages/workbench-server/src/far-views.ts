/**
 * The files of a folder of another computer that are seen in a viewer: a table, a picture, a text with its page, an HDF5 or a FITS file, a mesh
 * (ADR-0108, decision 22). Each is brought whole to a copy that is only to look at, and what reads the files of the project reads
 * that copy: there is one reader of each format. The copy is not a file of the project, and it goes with the folder.
 */
import { createHash } from "node:crypto";
import { mkdir, open, rename, rm, statfs, unlink } from "node:fs/promises";
import { join } from "node:path";
import { extensionOf, type FormatId, formatOf } from "@kinquiria/formats";
import { createDocumentService } from "./documents.js";
import { InvalidParams, refusal } from "./errors.js";
import { createFilesService } from "./files.js";
import { createFitsService } from "./fits/fits.js";
import type { SEEN_THERE } from "./folders-methods.js";
import { createHdf5Service } from "./hdf5.js";
import { createMeshService } from "./mesh/mesh.js";
import { METHODS, type Methods } from "./methods.js";
import type { PlaceFiles, PlaceStat } from "./places/place-files.js";
import { validate } from "./schema.js";

/** As in the files of the project: a larger text is only to read. */
const MOST_EDITED = 2 * 1024 * 1024;
/** A larger one stays there until the person asks for it. */
const MOST_UNASKED = 50 * 1024 * 1024;
/** What the copies of all the folders take on the disk: the ones that were looked at first go. */
const MOST_KEPT = 1024 * 1024 * 1024;
const PART = 1024 * 1024;
const TELL_EVERY_MS = 200;

const SEEN: ReadonlySet<FormatId> = new Set([
  "csv",
  "markdown",
  "image",
  "hdf5",
  "mesh",
  "molecule",
  "fits",
]);

type Method = (typeof SEEN_THERE)[number];
type Read = Methods["files.read2"]["result"];

export interface FarViewsOptions {
  /** A folder of the application, that is emptied. */
  readonly dir: string;
  readonly at: <T>(
    id: string,
    path: string,
    work: (files: PlaceFiles, there: string) => Promise<T>,
  ) => Promise<T>;
  readonly reading: (told: { id: string; path: string; bytes: number; of: number }) => void;
}

interface Copy {
  readonly name: string;
  readonly bytes: number;
  readonly changed: number;
}

export function createFarViews({ dir, at, reading }: FarViewsOptions) {
  const copies = new Map<string, Copy>();
  const coming = new Map<string, { over: AbortController; copy: Promise<Copy> }>();
  const keyOf = (id: string, path: string) => `${id}\0${path}`;
  const service = { projectDir: dir, changed: () => undefined };
  // Made with the first file: a project with no folder of another computer has nothing of this.
  let made: Promise<ReturnType<typeof readers>> | undefined;
  const readers = () => ({
    documents: createDocumentService(service),
    files: createFilesService({ ...service, watch: false }),
    hdf5: createHdf5Service({ projectDir: dir }),
    mesh: createMeshService({ projectDir: dir }),
    fits: createFitsService({ projectDir: dir }),
  });
  const ready = () => {
    made ??= (async () => {
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true, mode: 0o700 });
      return readers();
    })();
    return made;
  };
  /** Only its ending is of the person: any name of there is a name here. */
  const nameOf = (id: string, path: string) =>
    `${createHash("sha256").update(keyOf(id, path)).digest("hex").slice(0, 32)}${extensionOf(path).replace(/[^.\w-]/g, "")}`;

  const forget = async (key: string): Promise<void> => {
    coming.get(key)?.over.abort();
    const copy = copies.get(key);
    copies.delete(key);
    if (copy !== undefined) await rm(join(dir, copy.name), { force: true });
  };

  async function bring(
    id: string,
    path: string,
    files: PlaceFiles,
    there: string,
    { bytes, changed }: PlaceStat,
    signal: AbortSignal,
  ): Promise<Copy> {
    await ready();
    const key = keyOf(id, path);
    const disk = await statfs(dir);
    if (bytes > disk.bavail * disk.bsize)
      throw refusal("rejected", "There is no room for it on the disk of the project.");
    const name = nameOf(id, path);
    const aside = join(dir, `${name}.part`);
    let told = Date.now();
    const handle = await open(aside, "w", 0o600);
    try {
      for (let from = 0; from < bytes; ) {
        signal.throwIfAborted();
        const part = await files.readPart(there, from, Math.min(PART, bytes - from));
        if (part.length === 0) break;
        await handle.writeFile(part);
        from += part.length;
        if (Date.now() - told >= TELL_EVERY_MS) {
          told = Date.now();
          reading({ id, path, bytes: from, of: bytes });
        }
      }
      signal.throwIfAborted();
    } catch (error) {
      await handle.close();
      await unlink(aside).catch(() => undefined);
      throw signal.aborted ? refusal("stopped", "It was not opened: it was stopped.") : error;
    }
    await handle.close();
    await rename(aside, join(dir, name));
    const copy = { name, bytes, changed };
    copies.delete(key);
    copies.set(key, copy);
    let all = [...copies.values()].reduce((sum, one) => sum + one.bytes, 0);
    for (const [other, one] of [...copies]) {
      if (all <= MOST_KEPT || other === key) break;
      all -= one.bytes;
      await forget(other);
    }
    return copy;
  }

  /** The copy of what is there now; two who ask at once wait for the same one. */
  function copyOf(id: string, path: string, files: PlaceFiles, there: string, is: PlaceStat) {
    const key = keyOf(id, path);
    const had = copies.get(key);
    if (had !== undefined && had.bytes === is.bytes && had.changed === is.changed)
      return Promise.resolve(had);
    const now = coming.get(key);
    if (now !== undefined) return now.copy;
    const over = new AbortController();
    const copy = bring(id, path, files, there, is, over.signal).finally(() => {
      if (coming.get(key)?.over === over) coming.delete(key);
    });
    coming.set(key, { over, copy });
    return copy;
  }
  const isHere = (id: string, path: string, is: PlaceStat): boolean => {
    const had = copies.get(keyOf(id, path));
    return had !== undefined && had.bytes === is.bytes && had.changed === is.changed;
  };

  return {
    /** It as `files.read2` says it, or nothing: it is read as the text it is, or as nothing that is opened. */
    async read({ id, path }: Methods["folders.read"]["params"]): Promise<Read | undefined> {
      if (!SEEN.has(formatOf(path))) return undefined;
      const key = keyOf(id, path);
      const [is, name] = await at(id, path, async (files, there) => {
        const is = await files.stat(there);
        if (is.kind !== "file") throw refusal("rejected", "not a file");
        if (is.bytes > MOST_UNASKED && !isHere(id, path, is) && !coming.has(key))
          return [is, undefined] as const;
        // One that a person writes in may change twice in a second, which is all that some computers know of its time.
        if (is.bytes <= MOST_EDITED && !coming.has(key)) copies.delete(key);
        return [is, (await copyOf(id, path, files, there, is)).name] as const;
      });
      const modified = new Date(is.changed).toISOString();
      if (name === undefined)
        return {
          format: "binary",
          path,
          bytes: is.bytes,
          modified,
          candidates: [],
          facts: {},
          viewer: "binary",
          viewerFrom: "default",
          revision: `there:${is.bytes}:${is.changed}`,
          limit: { editable: false, reason: "It is large: it is brought when it is asked for." },
        };
      const { documents } = await ready();
      const read = await documents.read({ path: name, maxBytes: MOST_EDITED });
      return { ...read, path, modified };
    },
    /** Brings one that is large, because the person asked for it. */
    async fetch({
      id,
      path,
    }: Methods["folders.fetch"]["params"]): Promise<Methods["folders.fetch"]["result"]> {
      await at(id, path, async (files, there) =>
        copyOf(id, path, files, there, await files.stat(there)),
      );
      return {};
    },
    unfetch({ id, path }: Methods["folders.unfetch"]["params"]): Record<string, never> {
      coming.get(keyOf(id, path))?.over.abort();
      return {};
    },
    /** What a viewer asks of the file it shows, as it asks it of one of the project. */
    async view({
      id,
      method,
      params,
    }: Methods["folders.view"]["params"]): Promise<Methods["folders.view"]["result"]> {
      const [problem] = validate(METHODS[method].params, params, "params");
      if (problem !== undefined) throw new InvalidParams(problem);
      const asked = params as { readonly path: string };
      const { path } = asked;
      // It shows what was opened: a file that a job is writing would come whole again with each page of its rows.
      const { name } =
        copies.get(keyOf(id, path)) ??
        (await at(id, path, async (files, there) => {
          const is = await files.stat(there);
          if (is.bytes > MOST_UNASKED && !coming.has(keyOf(id, path)))
            throw refusal("rejected", "The file changed there. Open it again.");
          return copyOf(id, path, files, there, is);
        }));
      const { documents, files, hdf5, mesh, fits } = await ready();
      const here = { ...asked, path: name } as never;
      const answers: { [M in Method]: () => unknown } = {
        "files.read": () => files.read(here),
        "files.rows": () => documents.rows(here),
        "hdf5.tree": () => hdf5.tree(here),
        "hdf5.window": () => hdf5.window(here),
        "hdf5.attributes": () => hdf5.attributes(here),
        "mesh.open": () => mesh.open(here),
        "mesh.values": () => mesh.values(here),
        "mesh.cut": () => mesh.cut(here),
        "fits.open": () => fits.open(here),
        "fits.window": () => fits.window(here),
        "fits.picture": () => fits.picture(here),
      };
      const answer = (await answers[method]()) as Record<string, unknown>;
      return "path" in answer ? { ...answer, path } : answer;
    },
    /** The folder is not in the list any more, or its machine ended. */
    leave(id: string): void {
      for (const key of new Set([...copies.keys(), ...coming.keys()]))
        if (key.startsWith(`${id}\0`)) void forget(key);
    },
    async close(): Promise<void> {
      for (const { over } of coming.values()) over.abort();
      await Promise.allSettled([...coming.values()].map(({ copy }) => copy));
      copies.clear();
      (await made)?.mesh.close();
      if (made !== undefined) await rm(dir, { recursive: true, force: true });
    },
  };
}
