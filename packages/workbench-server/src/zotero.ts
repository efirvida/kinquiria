/**
 * Reads a Zotero library that is in use through the interface Zotero has on this computer (version 3 of its API, read only). Each
 * reference becomes a document to review with the rules of any other import: a title never joins two works. What is kept of
 * Zotero is, for each place that was read, its version, to ask later for what changed.
 */
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { layoutPath } from "@kinquiria/core";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { markdownOfHtml } from "@kinquiria/formats";
import type { AnnotationColor } from "@kinquiria/library";
import { MAX_ASSET_BYTES } from "@kinquiria/library";
import type { Box, Brought, BroughtMark, BroughtNote, BroughtService } from "./brought.js";
import { domainAsync, refusal } from "./errors.js";
import type { Methods } from "./methods.js";
import {
  type Bringing,
  bringReferences,
  type Going,
  type Hold,
  isPdf,
} from "./reference-import.js";

type Places = Methods["library.zotero.places"]["result"];
type Place = Extract<Places, { state: "ready" }>["places"][number];
type Read = Methods["library.zotero.read"];
type Json = Readonly<Record<string, unknown>>;

/** Where Zotero listens, unless the person changed its port. */
const ORIGIN = "http://127.0.0.1:23119";
const PLACE = /^(users\/0|groups\/\d+)(?:\/collections\/([A-Z0-9]{8}))?$/;
/** Zotero makes the text of every reference for one answer, so a large library takes its time. */
const PATIENCE_MS = 120_000;
/** How many references are asked for by name in one address. */
const KEYS_AT_ONCE = 50;
type Query = readonly (readonly [name: string, value: string])[];
interface Seen {
  /** By instance of Zotero and place: the versions of one say nothing about another. */
  readonly [key: string]: {
    readonly version: number;
    readonly at: string;
    /** What was read of what is around the references: what was not is all new when it is asked for. */
    readonly notes?: boolean;
    readonly collections?: boolean;
  };
}

export function createZotero(options: {
  readonly projectDir: string;
  readonly env: NodeJS.ProcessEnv;
  readonly now: () => Date;
  readonly hold: Hold;
  readonly keep: BroughtService["keep"];
  readonly free: BroughtService["free"];
  readonly bringing: Bringing;
}) {
  const origin = options.env.KINQUIRIA_ZOTERO ?? ORIGIN;
  const seenFile = layoutPath(options.projectDir, "imports", "zotero.json");

  const seen = async (): Promise<Seen> => {
    try {
      return JSON.parse(await readFile(seenFile, "utf8")) as Seen;
    } catch {
      return {}; // Never read, or damaged: everything is read again, and what is held already is not held twice.
    }
  };

  async function get(path: string, query: Query = []) {
    const url = new URL(`/api/${path}`, origin);
    for (const [name, value] of query) url.searchParams.append(name, value);
    const response = await fetch(url, {
      headers: { "Zotero-API-Version": "3" },
      redirect: "error",
      signal: AbortSignal.timeout(PATIENCE_MS),
    }).catch((cause: unknown) => {
      throw new Unreachable("closed", { cause });
    });
    if (response.status === 403) throw new Unreachable("forbidden");
    if (!response.ok)
      throw refusal("rejected", "Zotero answered with an error: {status}", {
        status: String(response.status),
      });
    return response;
  }
  const list = async (path: string, query?: Query): Promise<Json[]> => {
    const value: unknown = await (await get(path, query)).json();
    return Array.isArray(value) ? (value as Json[]) : [];
  };
  const instance = (response: Response) => response.headers.get("Zotero-Server-ID") ?? "";
  const keysAt = async (path: string, query: Query = []) => {
    const response = await get(path, [...query, ["format", "keys"]]);
    const keys = (await response.text()).split("\n").filter((line) => line.trim() !== "");
    return { keys, instance: instance(response) };
  };
  /**
   * What is not a reference: files and notes. They are taken out here: asked for the top items that are not files, Zotero 11
   * answers with the files of its references too.
   */
  const othersIn = async (library: string) => {
    const [files, notes] = [
      await keysAt(`${library}/items`, [["itemType", "attachment"]]),
      await keysAt(`${library}/items`, [["itemType", "note"]]),
    ];
    return { files: new Set(files.keys), notes: new Set(notes.keys) };
  };

  /** The references whose notes, or marks on their PDFs, are new or changed: Zotero does not count that as a change of them. */
  async function aroundSince(library: string, version: number): Promise<ReadonlySet<string>> {
    const parents = new Set<string>();
    const since: Query = [["since", String(version)]];
    for (const one of await list(`${library}/items`, [["itemType", "note"], ...since]))
      parents.add(String(object(one.data).parentItem));
    const marks = await list(`${library}/items`, [["itemType", "annotation"], ...since]);
    if (marks.length === 0) return parents;
    const pdfs = await pdfsOf(library);
    for (const one of marks) parents.add(String(pdfs.get(String(object(one.data).parentItem))));
    return parents;
  }

  /** The references of a place that are new or changed, or have something new around them; and its notes of no reference. */
  async function changedSince(place: string, library: string, version: number): Promise<string[]> {
    const others = await othersIn(library);
    const { keys } = await keysAt(`${place}/items/top`, [["since", String(version)]]);
    const changed = new Set(keys);
    const around = await aroundSince(library, version);
    if (around.size > 0)
      for (const key of (await keysAt(`${place}/items/top`)).keys)
        if (around.has(key)) changed.add(key);
    return [...changed].filter((key) => !others.files.has(key));
  }

  async function places(): Promise<Places> {
    try {
      const known = await seen();
      const groups = (await list("users/0/groups")).map((group) => ({
        id: `groups/${String(group.id)}`,
        name: textOf(object(group.data).name) ?? String(group.id),
      }));
      const found: Place[] = [];
      for (const { id, name } of [{ id: "users/0", name: "" }, ...groups]) {
        const others = await othersIn(id);
        const add = async (at: string, called: string, depth: number) => {
          const all = await keysAt(`${at}/items/top`);
          const last = known[`${all.instance} ${at}`];
          const changed =
            last === undefined ? undefined : (await changedSince(at, id, last.version)).length;
          found.push({
            id: at,
            name: called,
            depth,
            references: all.keys.filter((key) => !others.files.has(key) && !others.notes.has(key))
              .length,
            ...(last === undefined || changed === undefined
              ? {}
              : { read: { at: last.at, changed } }),
          });
        };
        await add(id, name, 0);
        for (const { key, depth, called } of tree(await list(`${id}/collections`)))
          await add(`${id}/collections/${key}`, called, depth);
      }
      return { state: "ready", places: found };
    } catch (failure) {
      if (failure instanceof Unreachable) return { state: failure.why };
      throw failure;
    }
  }

  /** The PDFs of a library of Zotero: the key of each with that of its reference, whose first one comes first. */
  async function pdfsOf(library: string): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    for (const item of await list(`${library}/items`, [["itemType", "attachment"]])) {
      const { parentItem, contentType } = object(item.data);
      if (typeof parentItem === "string" && contentType === "application/pdf")
        found.set(String(item.key), parentItem);
    }
    return found;
  }
  const firstPdfs = (pdfs: ReadonlyMap<string, string>) =>
    new Map([...pdfs].reverse().map(([pdf, item]) => [item, pdf]));

  /** The notes and the marks of a library, by the key of the reference they are of. */
  async function notesOf(library: string, instanceId: string, pdfs: ReadonlyMap<string, string>) {
    const first = firstPdfs(pdfs);
    const found = new Map<string, { notes: BroughtNote[]; marks: BroughtMark[] }>();
    const of = (item: string) => {
      const here = found.get(item) ?? { notes: [], marks: [] };
      found.set(item, here);
      return here;
    };
    for (const kind of ["note", "annotation"])
      for (const one of await list(`${library}/items`, [["itemType", kind]])) {
        const data = object(one.data);
        const parent = textOf(data.parentItem);
        if (parent === undefined) continue;
        if (kind === "note") {
          const note = noteOf(one, instanceId, library);
          if (note !== undefined) of(parent).notes.push(note);
          continue;
        }
        const item = pdfs.get(parent);
        const mark = item === undefined ? undefined : markOf(data, writerOf(one));
        if (item !== undefined && mark !== undefined)
          of(item).marks.push({
            key: keyOf(one, instanceId, library),
            ...mark,
            placed: first.get(item) === parent,
          });
      }
    return found;
  }

  /** Each collection by its key, with the names of those it is in: only the ones at or under `inside`, when one was asked for. */
  async function pathsOf(library: string, inside: string | undefined) {
    const paths = new Map<string, string[]>();
    let above: string[] = [];
    let from = 0;
    for (const { key, called, depth } of tree(await list(`${library}/collections`))) {
      above = [...above.slice(0, depth - 1), called];
      if (from > 0 && depth <= from) break;
      if (inside !== undefined && from === 0 && key !== inside) continue;
      if (inside !== undefined && from === 0) from = depth;
      if (above.every((name) => name !== ""))
        paths.set(key, inside === undefined ? above : above.slice(from - 1));
    }
    return paths;
  }

  async function bytesOf(attachment: string): Promise<Buffer | undefined> {
    const address = (await (await get(`${attachment}/file/view/url`)).text()).trim();
    if (!address.startsWith("file:")) return undefined;
    const file = fileURLToPath(address);
    const found = await stat(file).catch(() => undefined);
    if (!found?.isFile() || found.size > MAX_ASSET_BYTES) return undefined;
    const bytes = await readFile(file);
    // What answers on this port says which file to copy: only a PDF is taken from it.
    return isPdf(bytes) ? bytes : undefined;
  }

  async function read(params: Read["params"], going: Going): Promise<Read["result"]> {
    const { libraryId, place, what, pdfs } = params;
    const [, library, collection] = PLACE.exec(place) ?? [];
    if (library === undefined) throw refusal("not_found", "Zotero has no such place.");
    const last = what === "changed" ? await lastOf(place) : undefined;
    const whole =
      last === undefined ||
      (params.notes && last.notes !== true) ||
      (params.collections && last.collections !== true);
    const only = whole ? undefined : await changedSince(place, library, last.version);
    const found: Json[] = [];
    // All at once, or those that changed: Zotero takes an address of a certain length.
    const parts: Query[] =
      only === undefined
        ? [[]]
        : Array.from({ length: Math.ceil(only.length / KEYS_AT_ONCE) }, (_, at) => [
            ["itemKey", only.slice(at * KEYS_AT_ONCE, (at + 1) * KEYS_AT_ONCE).join(",")],
          ]);
    const response = await oneOf(place);
    const version = Number(response.headers.get("Last-Modified-Version"));
    for (const part of parts)
      found.push(
        ...(await list(`${place}/items/top`, [
          ...part,
          ["format", "json"],
          ["include", "data,csljson"],
        ])),
      );
    const isA = (item: Json, type: string) => object(item.data).itemType === type;
    const items = found.filter((item) => !isA(item, "attachment") && !isA(item, "note"));
    const source = `Zotero, ${await nameOf(library, collection)}`;
    const attached =
      (pdfs || params.notes) && items.length > 0
        ? await pdfsOf(library)
        : new Map<string, string>();
    const files = pdfs ? firstPdfs(attached) : new Map<string, string>();
    const written =
      params.notes && items.length > 0
        ? await notesOf(library, instance(response), attached)
        : new Map<string, never>();
    const paths =
      params.collections && items.length > 0
        ? await pathsOf(library, collection)
        : new Map<string, string[]>();
    const done = await bringReferences({
      items,
      source,
      libraryId,
      hold: options.hold,
      keep: options.keep,
      going,
      withIt: (item): Brought => {
        const { collections } = object(item.data);
        return {
          item: keyOf(item, instance(response), library),
          ...(written.get(String(item.key)) ?? { notes: [], marks: [] }),
          collections: (Array.isArray(collections) ? collections : []).flatMap((key) => {
            const path = paths.get(String(key));
            return path === undefined ? [] : [path];
          }),
        };
      },
      cslOf: entryOf,
      async pdfsOf(some) {
        const copied = new Map<Json, Buffer | undefined>();
        for (const item of some) {
          const attachment = files.get(String(item.key));
          if (attachment !== undefined)
            copied.set(item, await bytesOf(`${library}/items/${attachment}`));
        }
        return copied;
      },
    });
    // One that was stopped begins again: what is held already is not held twice.
    if (done.left !== undefined) return done;
    // Notes of no reference are of the project from now on: there is nothing to review about them.
    if (params.notes)
      done.notes += await options.free(
        found
          .filter((item) => isA(item, "note"))
          .flatMap((item) => noteOf(item, instance(response), library) ?? []),
      );
    if (Number.isSafeInteger(version) && version > 0)
      writeWhole(
        seenFile,
        jsonText({
          ...(await seen()),
          [`${instance(response)} ${place}`]: {
            version,
            at: options.now().toISOString(),
            notes: params.notes,
            collections: params.collections,
          },
        }),
      );
    return done;
  }

  /** The shortest answer about a place, for what its head says: which Zotero it is, and its version. */
  const oneOf = (place: string) =>
    get(`${place}/items/top`, [
      ["format", "keys"],
      ["limit", "1"],
    ]);

  /** The last time a place was read; nothing when it was not, or it was that of another Zotero. */
  async function lastOf(place: string): Promise<Seen[string] | undefined> {
    const response = await oneOf(place);
    return (await seen())[`${instance(response)} ${place}`];
  }

  async function nameOf(library: string, collection: string | undefined): Promise<string> {
    if (collection === undefined && library === "users/0") return "My Library";
    const path = collection === undefined ? library : `${library}/collections/${collection}`;
    const value = object(await (await get(path)).json());
    return textOf(object(value.data).name) ?? path;
  }

  return {
    places: () => domainAsync(places),
    read: (params: Read["params"]) =>
      domainAsync(async () => {
        try {
          return await options.bringing.begin((going) => read(params, going));
        } catch (failure) {
          if (!(failure instanceof Unreachable)) throw failure;
          throw failure.why === "closed"
            ? refusal("rejected", "Zotero does not answer. Is it open?")
            : refusal("rejected", "Zotero does not let other programs read it.");
        }
      }),
  };
}

class Unreachable extends Error {
  readonly why: "closed" | "forbidden";
  constructor(why: "closed" | "forbidden", options?: ErrorOptions) {
    super(why, options);
    this.why = why;
  }
}

const object = (value: unknown): Json =>
  typeof value === "object" && value !== null ? (value as Json) : {};
const textOf = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

const tagsOf = (data: Json): string[] =>
  (Array.isArray(data.tags) ? data.tags : []).flatMap((tag) => textOf(object(tag).tag) ?? []);

/**
 * The reference in CSL, as Zotero writes it, with what CSL has no place for: the tags of the person, and the key they cite it by.
 * Zotero's own address of the item is not a key to cite by, so it is kept beside it and not as its `id`.
 */
function entryOf(item: Json): Json {
  const data = object(item.data);
  const given: unknown = typeof item.csljson === "string" ? JSON.parse(item.csljson) : item.csljson;
  const { id: _address, ...csl } = object(Array.isArray(given) ? given[0] : given);
  const tags = tagsOf(data);
  const key = textOf(data.citationKey);
  return {
    ...(key === undefined ? {} : { id: key }),
    ...csl,
    ...(tags.length === 0 ? {} : { keyword: tags }),
    zotero: item.key,
  };
}

/** The collections in the order of their names, each after the one it is in. */
function tree(collections: readonly Json[]): { key: string; called: string; depth: number }[] {
  const rows = collections.map((collection) => {
    const { name, parentCollection } = object(collection.data);
    return { key: String(collection.key), called: textOf(name) ?? "", parent: parentCollection };
  });
  const under = (parent: string | undefined, depth: number): ReturnType<typeof tree> =>
    rows
      .filter((row) => (typeof row.parent === "string" ? row.parent : undefined) === parent)
      .sort((a, b) => a.called.localeCompare(b.called))
      .flatMap(({ key, called }) => [{ key, called, depth }, ...under(key, depth + 1)]);
  return under(undefined, 1);
}

/** Who wrote it, in a library of a group: there it may be somebody else, and it is said. */
const writerOf = (item: Json): string | undefined =>
  textOf(object(item.data).annotationAuthorName) ??
  (object(item.library).type === "group"
    ? (textOf(object(object(item.meta).createdByUser).name) ??
      textOf(object(object(item.meta).createdByUser).username))
    : undefined);

/** The same for every reading of the same Zotero. */
const keyOf = (item: Json, instanceId: string, library: string): string =>
  `zotero ${instanceId} ${library} ${String(item.key)}`;

function noteOf(item: Json, instanceId: string, library: string): BroughtNote | undefined {
  const data = object(item.data);
  const text = markdownOfHtml(textOf(data.note) ?? "");
  if (text === "") return undefined;
  const writer = writerOf(item);
  return {
    key: keyOf(item, instanceId, library),
    text: writer === undefined ? text : `${text}\n\n— ${writer}`,
    ...taggedAt(data),
  };
}

function taggedAt(data: Json): Pick<BroughtNote, "tags" | "created"> {
  const created = Date.parse(textOf(data.dateAdded) ?? "");
  return {
    tags: tagsOf(data),
    ...(Number.isNaN(created) ? {} : { created: new Date(created).toISOString() }),
  };
}

/** The eight colours of Zotero, as the five there are here. */
const COLOURS: Readonly<Record<string, AnnotationColor>> = {
  "#ffd400": "yellow",
  "#ff6666": "pink",
  "#5fb236": "green",
  "#2ea8e5": "blue",
  "#a28ae5": "blue",
  "#e56eee": "pink",
  "#f19837": "orange",
};

/** A mark on a PDF. A drawing by hand, or an area with no words, has nothing that a note can keep. */
function markOf(
  data: Json,
  writer: string | undefined,
): Omit<BroughtMark, "key" | "placed"> | undefined {
  const quote = textOf(data.annotationText);
  // A comment has a few marks of HTML, and its lines are those of a text.
  const text = markdownOfHtml((textOf(data.annotationComment) ?? "").replace(/\r?\n/g, "<br>"));
  if (quote === undefined && text === "") return undefined;
  let position: Json = {};
  try {
    position = object(JSON.parse(textOf(data.annotationPosition) ?? "{}"));
  } catch {
    // A place that cannot be read: its words are kept.
  }
  const page = Number(position.pageIndex) + 1;
  const boxes = (Array.isArray(position.rects) ? position.rects : []).filter(
    (box): box is Box => Array.isArray(box) && box.length === 4 && box.every(Number.isFinite),
  );
  const color = COLOURS[String(data.annotationColor).toLowerCase()];
  return {
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    boxes,
    text: writer === undefined ? text : [text, `— ${writer}`].filter(Boolean).join("\n\n"),
    ...(quote === undefined ? {} : { quote }),
    ...(color === undefined ? {} : { color }),
    ...taggedAt(data),
  };
}
