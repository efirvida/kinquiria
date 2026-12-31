/**
 * Analysis in a folder of another computer (ADR-0108, decision 14): which folders a project works in, and their files. The
 * files are only there: nothing is copied here. What the person writes over is what they read, or it is refused.
 */
import { randomUUID } from "node:crypto";
import {
  chooseViewer,
  decodeText,
  encodeText,
  isTextFormat,
  mediaTypeOf,
  missingIn,
  SNIFF_BYTES,
} from "@kinquiria/formats";
import { copyNames } from "./copy-names.js";
import { newText, revisionOf } from "./documents.js";
import { InvalidParams, type MethodError, refusal } from "./errors.js";
import type { Methods } from "./methods.js";
import { PlaceError, type PlaceFiles } from "./places/place-files.js";
import type { PlaceMachine } from "./places/place-machine.js";
import { isModule, type PlaceModules } from "./places/place-modules.js";
import type { PlaceQueue } from "./places/place-queue.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

type Folder = Methods["folders.add"]["result"]["folder"];
/** What was asked of a computer, each with its time. */
interface Known {
  readonly modules?: Methods["folders.modules"]["result"];
  readonly words?: Methods["folders.words"]["result"];
}
type Entry = Methods["folders.tree"]["result"]["entries"][number];

/** The size the editor is built for: a longer text is only looked at, by its end. */
const MOST_EDITED = 2 * 1024 * 1024;
const END_SHOWN = 512 * 1024;
/** A connection that nobody used for a while is closed: a centre counts them. */
const IDLE_MS = 10 * 60_000;

export interface FarFoldersOptions {
  /** Where the list of the project is kept. */
  readonly listFile: string;
  /** The computers whose files can be reached. */
  readonly computers: () => readonly string[];
  /** A connection to the files of one of them. */
  readonly open: (computer: string) => PlaceFiles;
  readonly idleMs?: number;
  /** Of one of them, with the lines before any work there; nothing where there can be none. */
  readonly toolsOf: (computer: string) => {
    readonly modules: PlaceModules | undefined;
    readonly queue: PlaceQueue | undefined;
    readonly before: string;
  };
  /** Who gives a machine for a folder of one of them. */
  readonly machineOf: (computer: string) => PlaceMachine | undefined;
  /** Where what each computer has is kept: its modules, and the words of its queue. It is the same for every project. */
  readonly knownFile: string;
  readonly now: () => Date;
  /** A folder is not in the list any more. */
  readonly gone: (id: string) => void;
}

const GIVES_BACK_EVERY_MS = 60_000;

const isMissing = (error: unknown): boolean =>
  error instanceof PlaceError && error.problem === "not_found";

/** A folder as it is written: where the person begins there is `~`, as in a terminal. */
const writtenFolder = (path: string): string => {
  const wanted = path.trim().replace(/^~(\/|$)/, "");
  return wanted.replace(/(?<=[^/\\:])[/\\]+$/, "");
};

/** Makes a folder there, with those above it that are missing. */
async function makeWhole(files: PlaceFiles, path: string): Promise<void> {
  try {
    await files.makeFolder(path);
  } catch (error) {
    const above = path.replace(/[/\\][^/\\]*$/, "");
    if (!isMissing(error) || above === "" || above === path) throw error;
    await makeWhole(files, above);
    await files.makeFolder(path);
  }
}

const inWords = (error: PlaceError, name: string): MethodError => {
  switch (error.problem) {
    case "not_found":
      return refusal("not_found", "It is not there on {name}.", { name });
    case "denied":
      return refusal("rejected", "Your account on {name} may not do that.", { name });
    case "exists":
      return refusal("rejected", "There is already something with that name on {name}.", { name });
    case "not_empty":
      return refusal("rejected", "The folder is not empty: delete first what is in it.");
    case "too_large":
      return refusal("rejected", "The file is too large.");
    case "gone":
    case "silent":
      return error.said === ""
        ? refusal("rejected", "{name} does not answer.", { name })
        : refusal("rejected", "{name} does not answer. It says: {said}", {
            name,
            said: error.said,
          });
    default:
      return refusal("rejected", "{name} says: {said}", {
        name,
        said: error.said || error.problem,
      });
  }
};

/** The names of a path of the folder. Its links may go out of it, as on that computer; what is written may not. */
const partsOf = (path: string): string[] => {
  const parts = path.split("/");
  if (parts.some((part) => part === "" || part === "." || part === ".." || part.includes("\0")))
    throw refusal("rejected", "That is not a path inside of the folder.");
  return parts;
};

export function createFarFolders(options: FarFoldersOptions) {
  const list = (): Folder[] => {
    const { folders } = readConfiguration(options.listFile) as { folders?: unknown };
    return Array.isArray(folders)
      ? (folders as Folder[])
          .filter(({ id, path }) => typeof id === "string" && !!path)
          .map((one) => ({ ...one, modules: one.modules ?? [], before: one.before ?? "" }))
      : [];
  };
  const find = (id: string): Folder => {
    const found = list().find((one) => one.id === id);
    if (found === undefined) throw refusal("not_found", "That folder is not in the list any more.");
    return found;
  };

  const over = new AbortController();
  const known = () => readConfiguration(options.knownFile) as Record<string, Known>;
  /** What is kept of a computer, or what it says now. */
  async function asked<K extends keyof Known>(
    computer: string,
    what: K,
    again: boolean,
    ask: () => Promise<NonNullable<Known[K]>>,
  ): Promise<NonNullable<Known[K]>> {
    const had = known()[computer]?.[what];
    if (!again && had !== undefined) return had as NonNullable<Known[K]>;
    const found = await ask();
    const now = known();
    writeConfiguration(options.knownFile, {
      ...now,
      [computer]: { ...now[computer], [what]: found },
    });
    return found;
  }
  const wordsOf = (computer: string, again = false) =>
    asked(computer, "words", again, async () => {
      const at = options.now().toISOString();
      const words = await options.toolsOf(computer).queue?.words(computer, over.signal);
      return { at, ...(words === undefined ? {} : { words }) };
    });
  const checked = (modules: readonly string[], before: string): void => {
    const wrong = modules.find((name) => !isModule(name));
    if (wrong !== undefined)
      throw refusal("rejected", "“{name}” is not the name of a module.", { name: wrong });
    if (before.includes("\0")) throw new InvalidParams("params.before: not a text");
  };

  const open = new Map<string, { files: PlaceFiles; idle: NodeJS.Timeout; busy: number }>();
  const drop = (computer: string) => {
    const one = open.get(computer);
    if (one === undefined) return;
    clearTimeout(one.idle);
    one.files.close();
    open.delete(computer);
  };
  /** Does something with the files of a computer, and says in words why it could not. */
  async function on<T>(computer: string, work: (files: PlaceFiles) => Promise<T>): Promise<T> {
    if (!options.computers().includes(computer)) {
      drop(computer);
      throw refusal("not_found", "The computer {name} is not in the list any more.", {
        name: computer,
      });
    }
    const one = open.get(computer) ?? {
      files: options.open(computer),
      idle: setTimeout(() => undefined, 0),
      busy: 0,
    };
    open.set(computer, one);
    clearTimeout(one.idle);
    one.busy += 1;
    try {
      return await work(one.files);
    } catch (error) {
      throw error instanceof PlaceError ? inWords(error, computer) : error;
    } finally {
      one.busy -= 1;
      if (one.busy === 0 && open.get(computer) === one) {
        one.idle = setTimeout(() => drop(computer), options.idleMs ?? IDLE_MS);
        one.idle.unref();
      }
    }
  }
  /** The same, with a path of one of the folders. */
  const at = <T>(
    id: string,
    path: string,
    work: (files: PlaceFiles, there: string) => Promise<T>,
  ) => {
    const { computer, path: root } = find(id);
    const parts = path === "" ? [] : partsOf(path);
    return on(computer, (files) =>
      work(
        files,
        parts.reduce((folder, name) => files.join(folder, name), root),
      ),
    );
  };
  const nameOf = (path: string): string => path.split(/[/\\]/).filter(Boolean).at(-1) ?? path;
  const kindOf = (files: PlaceFiles, folder: string, name: string) =>
    files.stat(files.join(folder, name)).then(
      ({ kind }) => kind,
      // A link to nothing is shown, as the file that it is not.
      () => "file" as const,
    );
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, undefined, { numeric: true });

  async function read(id: string, path: string): Promise<object> {
    return at(id, path, async (files, there) => {
      const { kind, bytes, changed } = await files.stat(there);
      if (kind !== "file") throw refusal("rejected", "not a file");
      const whole = bytes <= MOST_EDITED;
      const raw = whole ? await files.read(there, MOST_EDITED) : undefined;
      const head = raw?.subarray(0, SNIFF_BYTES) ?? (await files.readPart(there, 0, SNIFF_BYTES));
      const chosen = chooseViewer({ path, head, associations: [] });
      const mediaType = mediaTypeOf(path);
      const where = {
        path,
        bytes: raw?.length ?? bytes,
        modified: new Date(changed).toISOString(),
        candidates: [],
        facts: {},
        viewerFrom: "default" as const,
        ...(mediaType === undefined ? {} : { mediaType }),
      };
      const isText = isTextFormat(chosen.format) || /\.svg$/i.test(path);
      const decoded = isText ? decodeText(raw ?? head, raw === undefined) : undefined;
      if (decoded === undefined)
        return {
          format: "binary",
          ...where,
          viewer: "binary",
          // It is only to know that it is another one: what cannot be opened is not read whole to be told apart.
          revision: raw === undefined ? `there:${bytes}:${changed}` : revisionOf(raw),
        };
      const text = { format: "text", ...where, viewer: "text", encoding: decoded.encoding };
      if (raw !== undefined)
        return { ...text, revision: revisionOf(raw), content: { text: decoded.text } };
      const end = await files.readPart(there, bytes - END_SHOWN, END_SHOWN);
      // From a whole line, so that no letter is cut either.
      const last = end.subarray(end.indexOf(0x0a) + 1);
      return {
        ...text,
        revision: `there:${bytes}:${changed}`,
        content: { text: decodeText(last, true)?.text ?? last.toString("latin1") },
        limit: {
          editable: false,
          reason: "This file is very long: its last part is here, and it is only to read.",
        },
      };
    });
  }

  const add = ({
    computer,
    path,
  }: Methods["folders.add"]["params"]): Promise<Methods["folders.add"]["result"]> =>
    on(computer, async (files) => {
      const whole = await files.real(writtenFolder(path));
      if ((await files.stat(whole)).kind !== "folder")
        throw refusal("rejected", "That is a file: choose the folder it is in.");
      const now = list();
      const same = now.find((one) => one.computer === computer && one.path === whole);
      if (same !== undefined) return { folder: same };
      const folder = {
        id: randomUUID(),
        computer,
        path: whole,
        name: nameOf(whole),
        modules: [],
        before: "",
      };
      writeConfiguration(options.listFile, { folders: [...now, folder] });
      return { folder };
    });

  const isListed = (computer: string) => list().some((one) => one.computer === computer);
  /** A machine that no folder has costs and cannot be used: it is given back, now or when it comes. */
  function giveBack(computer: string, tries = 20): void {
    const machine = options.machineOf(computer);
    if (machine === undefined || !machine.left() || isListed(computer)) return;
    void machine.end(over.signal).catch(() => {
      if (tries > 1 && !over.signal.aborted)
        setTimeout(() => giveBack(computer, tries - 1), GIVES_BACK_EVERY_MS).unref();
    });
  }

  return {
    list: (): Methods["folders.list"]["result"] => ({
      folders: list(),
      computers: [...options.computers()],
      // One that was taken out of the list may still have the machine of a folder.
      machines: [
        ...new Set([...options.computers(), ...list().map(({ computer }) => computer)]),
      ].flatMap((computer) => {
        const machine = options.machineOf(computer);
        if (machine === undefined) return [];
        const kinds = machine.kinds.map(({ name, cores, memoryGb, gpus }) => ({
          name,
          cores,
          memoryGb,
          gpus,
        }));
        return [{ computer, kinds }];
      }),
    }),
    look: ({
      computer,
      path = "",
      make = false,
    }: Methods["folders.look"]["params"]): Promise<Methods["folders.look"]["result"]> =>
      on(computer, async (files) => {
        const wanted = writtenFolder(path);
        const read = async () => {
          const here = await files.real(wanted);
          return { here, entries: await files.list(here) };
        };
        const { here, entries } = await read().catch(async (error: unknown) => {
          if (!isMissing(error)) throw error;
          if (!make)
            throw refusal("not_found", "There is no such folder on {name}.", { name: computer });
          await makeWhole(files, wanted);
          return read();
        });
        const kinds = await Promise.all(
          entries.map(async ({ name, kind }) => ({
            name,
            kind: kind === "link" ? await kindOf(files, here, name) : kind,
          })),
        );
        const above = await files.real(`${here.replace(/\/$/, "")}/..`);
        return {
          path: here,
          folders: kinds
            .filter(({ name, kind }) => kind === "folder" && !name.startsWith("."))
            .sort(byName)
            .map(({ name }) => name),
          ...(above === here ? {} : { above }),
        };
      }),
    add,
    async machine({
      computer,
      kind,
    }: Methods["folders.machine"]["params"]): Promise<Methods["folders.machine"]["result"]> {
      const machine = options.machineOf(computer);
      if (machine === undefined || !options.computers().includes(computer))
        throw refusal("not_found", "{name} gives no machines.", { name: computer });
      if (machine.left() && !isListed(computer)) await machine.end(over.signal);
      const path = await machine.make(kind, over.signal);
      // The folders of the one that ended are not anywhere.
      drop(computer);
      const ended = list().filter((one) => one.computer === computer);
      writeConfiguration(options.listFile, {
        folders: list().filter((one) => one.computer !== computer),
      });
      for (const { id } of ended) options.gone(id);
      try {
        return await add({ computer, path });
      } catch (error) {
        giveBack(computer);
        throw error;
      }
    },
    resume(): void {
      for (const computer of options.computers()) giveBack(computer);
    },
    async remove({ id }: Methods["folders.remove"]["params"]): Promise<Record<string, never>> {
      const { computer } = find(id);
      await options.machineOf(computer)?.end(over.signal);
      const rest = list().filter((one) => one.id !== id);
      writeConfiguration(options.listFile, { folders: rest });
      if (!rest.some((one) => one.computer === computer)) drop(computer);
      options.gone(id);
      return {};
    },
    tree: ({
      id,
      dir = "",
    }: Methods["folders.tree"]["params"]): Promise<Methods["folders.tree"]["result"]> =>
      at(id, dir, async (files, there) => {
        const entries = await Promise.all(
          (await files.list(there)).map(async ({ name, kind, bytes }): Promise<Entry> => {
            const is = kind === "link" ? await kindOf(files, there, name) : kind;
            const path = dir === "" ? name : `${dir}/${name}`;
            return is === "folder"
              ? { path, name, kind: "dir" }
              : { path, name, kind: "file", size: bytes };
          }),
        );
        const order = ({ kind }: Entry) => (kind === "dir" ? 0 : 1);
        return { entries: entries.sort((a, b) => order(a) - order(b) || byName(a, b)) };
      }),
    read: async ({ id, path }: Methods["folders.read"]["params"]) =>
      (await read(id, path)) as Methods["folders.read"]["result"],
    write: ({
      id,
      path,
      text,
      baseRevision,
      encoding = "utf-8",
    }: Methods["folders.write"]["params"]): Promise<Methods["folders.write"]["result"]> =>
      at(id, path, async (files, there) => {
        const missing = missingIn(text, encoding);
        if (missing !== undefined)
          throw refusal(
            "rejected",
            "Latin 1 does not have the character “{missing}”: choose UTF-8 for this file",
            { missing },
          );
        const data = Buffer.from(encodeText(text, encoding));
        if (!baseRevision.startsWith("sha256:"))
          throw refusal("rejected", "This file is only to read here.");
        try {
          await files.write(there, data, baseRevision.slice("sha256:".length));
        } catch (error) {
          if (!(error instanceof PlaceError) || error.problem !== "changed") throw error;
          const now = await files.read(there, MOST_EDITED).catch((why: unknown) => {
            if (!(why instanceof PlaceError) || why.problem !== "too_large") throw why;
            throw refusal(
              "rejected",
              "The file changed there, and it is too long now to be saved from here: copy what you wrote.",
            );
          });
          throw refusal("conflict", "the file changed since it was read", undefined, {
            revision: revisionOf(now),
          });
        }
        return { revision: revisionOf(data) };
      }),
    async create({
      id,
      path,
      batch = false,
    }: Methods["folders.create"]["params"]): Promise<Record<string, never>> {
      const { computer, modules, before } = find(id);
      const { words } = batch ? await wordsOf(computer) : {};
      const name = nameOf(path).replace(/\.[^.]*$/, "");
      const text =
        words === undefined
          ? newText(path)
          : (options.toolsOf(computer).queue?.begin({ words, name, modules, before }) ?? "");
      return at(id, path, async (files, there) => {
        await files.write(there, Buffer.from(text), "new");
        return {};
      });
    },
    mkdir: ({ id, path }: Methods["folders.mkdir"]["params"]) =>
      at(id, path, async (files, there) => {
        await files.makeFolder(there);
        return {};
      }),
    rename: ({ id, from, to }: Methods["folders.rename"]["params"]) =>
      at(id, from, async (files, there) => {
        const root = find(id).path;
        await files.move(
          there,
          partsOf(to).reduce((folder, name) => files.join(folder, name), root),
        );
        return {};
      }),
    duplicate: ({
      id,
      path,
    }: Methods["folders.duplicate"]["params"]): Promise<Methods["folders.duplicate"]["result"]> =>
      at(id, path, async (files, there) => {
        const parts = partsOf(path);
        const folder = parts.slice(0, -1);
        const above = folder.reduce((one, name) => files.join(one, name), find(id).path);
        for (const name of copyNames(nameOf(path)))
          try {
            await files.copy(there, files.join(above, name));
            return { path: [...folder, name].join("/") };
          } catch (error) {
            if (!(error instanceof PlaceError) || error.problem !== "exists") throw error;
          }
        throw refusal("rejected", "there are too many copies of this file");
      }),
    delete: ({ id, path }: Methods["folders.delete"]["params"]) => {
      partsOf(path);
      return at(id, path, async (files, there) => {
        await files.remove(there);
        return {};
      });
    },
    modules: ({ id, again = false }: Methods["folders.modules"]["params"]) => {
      const { computer } = find(id);
      return asked(computer, "modules", again, async () => {
        const at = options.now().toISOString();
        const modules = await options.toolsOf(computer).modules?.list(computer, over.signal);
        return { at, ...(modules === undefined ? {} : { modules: [...modules] }) };
      });
    },
    words: ({ id, again }: Methods["folders.words"]["params"]) => wordsOf(find(id).computer, again),
    known(): Methods["folders.known"]["result"] {
      const [learnt, folders, here] = [known(), list(), options.computers()];
      return {
        computers: [...new Set(folders.map(({ computer }) => computer))].flatMap((computer) => {
          const { words: { at, words } = {}, modules: { modules } = {} } = learnt[computer] ?? {};
          if (!here.includes(computer) || at === undefined || words === undefined) return [];
          const loaded = folders.flatMap((one) => (one.computer === computer ? one.modules : []));
          return [
            {
              computer,
              at,
              words,
              loaded: [...new Set(loaded)],
              ...(modules === undefined ? {} : { modules }),
            },
          ];
        }),
      };
    },
    prepare({ id, modules, before }: Methods["folders.prepare"]["params"]): Record<string, never> {
      find(id);
      checked(modules, before);
      writeConfiguration(options.listFile, {
        folders: list().map((one) => (one.id === id ? { ...one, modules, before } : one)),
      });
      return {};
    },
    async attempt({
      id,
      modules,
      before: after,
    }: Methods["folders.attempt"]["params"]): Promise<Methods["folders.attempt"]["result"]> {
      const { computer, path } = find(id);
      checked(modules, after);
      const { modules: place, before } = options.toolsOf(computer);
      if (place === undefined)
        throw refusal("rejected", "{name} has no modules.", { name: computer });
      const tried = await place.attempt(computer, path, { before, modules, after }, over.signal);
      return "said" in tried ? { said: tried.said } : { loaded: [...tried.loaded] };
    },
    find,
    at,
    /** How a file begins, as text. */
    head: (id: string, path: string): Promise<string> =>
      at(id, path, async (files, there) =>
        (await files.readPart(there, 0, SNIFF_BYTES)).toString("latin1"),
      ),
    /** How it is reached changed, or it is not in the list any more: nothing that was known of it holds. */
    changed(computer: string): void {
      drop(computer);
      const { [computer]: _, ...rest } = known();
      writeConfiguration(options.knownFile, rest);
    },
    close(): void {
      over.abort();
      for (const computer of [...open.keys()]) drop(computer);
    },
  };
}
