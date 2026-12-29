/**
 * Copies a file or a folder of another computer into the project, with where it came from (ADR-0108, decision 20). Nothing of
 * the project is written over: what is the same is left, and only a copy that nobody changed here takes what is there now.
 */
import { randomBytes } from "node:crypto";
import { lstat, mkdir, open, statfs, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { AllCameFrom, CameFrom } from "./came-from.js";
import type { DocumentService } from "./documents.js";
import { refusal } from "./errors.js";
import { errno, sha256OfFile } from "./file-io.js";
import type { Methods } from "./methods.js";
import { PlaceError, type PlaceFiles } from "./places/place-files.js";

type Folder = Methods["folders.add"]["result"]["folder"];

/** A file of there: its place under what is copied, with `/`, and what it was when it was looked at. */
interface Found {
  readonly path: string;
  readonly there: string;
  readonly bytes: number;
  readonly changed: number;
}

const PART = 4 * 1024 * 1024;
/** A small file is a few questions, and each one goes there and back: many are asked at the same time. */
const AT_ONCE = 16;
const MOST_FILES = 20_000;
const TELL_EVERY_MS = 250;

export interface FarCopiesOptions {
  readonly projectDir: string;
  readonly folder: (id: string) => Folder;
  /** Does something with the files of a folder, at one of its paths. */
  readonly at: <T>(
    id: string,
    path: string,
    work: (files: PlaceFiles, there: string) => Promise<T>,
  ) => Promise<T>;
  /** What was run in a folder before a time, the last one or the one that a path names. */
  readonly ranBefore: (
    folder: string,
    time: number,
    path: string,
  ) => Pick<CameFrom, "line" | "number" | "modules">;
  readonly documents: Pick<DocumentService, "placeOf" | "receive">;
  readonly cameFrom: Pick<AllCameFrom, "of" | "record">;
  readonly now: () => Date;
  readonly copied: (data: { copy: string; bytes: number }) => void;
}

async function filesUnder(
  files: PlaceFiles,
  there: string,
  signal?: AbortSignal,
): Promise<Found[]> {
  const { kind, bytes, changed } = await files.stat(there);
  if (kind === "file") return [{ path: "", there, bytes, changed }];
  if (kind !== "folder") throw refusal("rejected", "Only files and folders are copied.");
  const found: Found[] = [];
  /** `above`: the folders on the way, so that a link to one of them does not go round for ever. */
  const look = async (folder: string, path: string, above: readonly string[]): Promise<void> => {
    signal?.throwIfAborted();
    const real = await files.real(folder);
    if (above.includes(real)) return;
    const entries = await Promise.all(
      (await files.list(folder)).map(async (entry) => {
        const one = files.join(folder, entry.name);
        const is =
          entry.kind === "link"
            ? await files.stat(one).catch((error: unknown) => {
                // A link to nothing has nothing to copy.
                if (error instanceof PlaceError && error.problem === "not_found") return undefined;
                throw error;
              })
            : entry;
        return { name: entry.name, one, is };
      }),
    );
    for (const { name, one, is } of entries) {
      // The history of another repository is not a result.
      if (name === ".git") continue;
      const inside = path === "" ? name : `${path}/${name}`;
      if (is?.kind === "folder") await look(one, inside, [...above, real]);
      else if (is?.kind === "file")
        found.push({ path: inside, there: one, bytes: is.bytes, changed: is.changed });
      if (found.length > MOST_FILES)
        throw refusal("rejected", "It has more than {most} files. Copy one of its folders.", {
          most: MOST_FILES,
        });
    }
  };
  await look(there, "", []);
  return found;
}

export function createFarCopies(options: FarCopiesOptions) {
  const { documents, cameFrom } = options;
  const going = new Map<string, AbortController>();
  const otherFile = (path: string) =>
    refusal("conflict", "{path} is another file, or it was changed here. Choose another folder.", {
      path,
    });

  /** What of it is to be copied, and over what; nothing for what was copied already and is the same. */
  async function planned(found: Found, to: string) {
    const { rel, target } = documents.placeOf(to);
    const here = await lstat(target).catch((error: unknown) => {
      if (errno(error) === "ENOENT") return undefined;
      throw error;
    });
    if (here === undefined) return { found, rel, target };
    if (!here.isFile()) throw otherFile(rel);
    const came = cameFrom.of(rel);
    if (came === undefined || came.path !== found.there) {
      // The same bytes are the same file, and that is known when they are here.
      if (here.size !== found.bytes) throw otherFile(rel);
      return { found, rel, target };
    }
    const revision = await sha256OfFile(target);
    if (revision !== came.revision) {
      if (here.size !== found.bytes) throw otherFile(rel);
      return { found, rel, target };
    }
    return here.size === found.bytes && Date.parse(came.written) === found.changed
      ? undefined
      : { found, rel, target, over: revision };
  }

  /** Where something of there would be in the project. */
  function placeIn(path: string, to: string): string {
    const name = path.split("/").at(-1) ?? path;
    const into = to
      .trim()
      .replace(/^(\.\/)+/, "")
      .replace(/\/+$/, "");
    return documents.placeOf(into === "" || into === "." ? name : `${into}/${name}`).rel;
  }

  async function bring({
    copy,
    id,
    path,
    to,
  }: Methods["folders.bring"]["params"]): Promise<Methods["folders.bring"]["result"]> {
    const { computer, path: root } = options.folder(id);
    const top = placeIn(path, to);
    const over = new AbortController();
    const { signal } = over;
    going.set(copy, over);
    const done: Record<string, CameFrom> = {};
    let bytes = 0;
    let told = 0;
    const tell = (more: number) => {
      bytes += more;
      const now = Date.now();
      if (now - told < TELL_EVERY_MS) return;
      told = now;
      options.copied({ copy, bytes });
    };
    try {
      await options.at(id, path, async (files, there) => {
        const found = await filesUnder(files, there, signal);
        const left: NonNullable<Awaited<ReturnType<typeof planned>>>[] = [];
        for (const one of found) {
          signal.throwIfAborted();
          const plan = await planned(one, one.path === "" ? top : `${top}/${one.path}`);
          if (plan === undefined) tell(one.bytes);
          else left.push(plan);
        }
        const disk = await statfs(options.projectDir);
        const needs = left.reduce((sum, one) => sum + one.found.bytes, 0);
        if (needs > disk.bavail * disk.bsize)
          throw refusal("rejected", "There is no room for it on the disk of the project.");

        const one = async ({ found: file, rel, target, over: before }: (typeof left)[number]) => {
          const aside = join(
            dirname(target),
            `.${basename(target).slice(0, 80)}.${randomBytes(4).toString("hex")}.part`,
          );
          await mkdir(dirname(target), { recursive: true });
          try {
            const handle = await open(aside, "wx");
            try {
              for (let from = 0; from < file.bytes; ) {
                signal.throwIfAborted();
                const part = await files.readPart(
                  file.there,
                  from,
                  Math.min(PART, file.bytes - from),
                );
                if (part.length === 0) break;
                await handle.writeFile(part);
                from += part.length;
                tell(part.length);
              }
              await handle.sync();
            } finally {
              await handle.close();
            }
            // Half of one text and half of the next is not a result.
            const now = await files.stat(file.there);
            if (now.bytes !== file.bytes || now.changed !== file.changed)
              throw refusal(
                "rejected",
                "{path} is being written on {name}. Copy it when it has ended.",
                { path: file.there, name: computer },
              );
            signal.throwIfAborted();
            const revision = await sha256OfFile(aside);
            if (!(await documents.receive(rel, aside, revision, before))) throw otherFile(rel);
            done[rel] = {
              computer,
              folder: root,
              path: file.there,
              written: new Date(file.changed).toISOString(),
              at: options.now().toISOString(),
              revision,
              ...options.ranBefore(id, file.changed, file.there),
            };
          } finally {
            await unlink(aside).catch(() => undefined);
          }
        };
        const next = left.values();
        const hands = Array.from({ length: AT_ONCE }, async () => {
          for (const plan of next) await one(plan);
        });
        try {
          await Promise.all(hands);
        } catch (error) {
          // The others end what they have in their hands before anything is said.
          over.abort();
          await Promise.allSettled(hands);
          throw error;
        }
      });
      return { path: top };
    } catch (error) {
      if (signal.aborted && (error as Error).name === "AbortError")
        throw refusal("rejected", "The copy was stopped.");
      throw error;
    } finally {
      going.delete(copy);
      cameFrom.record(done);
    }
  }

  return {
    bring,
    placeIn,
    measure: ({ id, path }: Methods["folders.measure"]["params"]) =>
      options.at(id, path, async (files, there) => {
        const found = await filesUnder(files, there);
        return { files: found.length, bytes: found.reduce((sum, { bytes }) => sum + bytes, 0) };
      }),
    /** What was copied stays, and the same copy goes on from it. */
    leave({ copy }: Methods["folders.leave"]["params"]): Record<string, never> {
      going.get(copy)?.abort();
      return {};
    },
    close(): void {
      for (const one of going.values()) one.abort();
    },
  };
}
