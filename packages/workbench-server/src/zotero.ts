/**
 * Reads a Zotero library that is in use through the interface Zotero has on this computer (version 3 of its API, read only). Each
 * reference becomes a document to review with the rules of any other import: a title never joins two works. What is kept of
 * Zotero is, for each place that was read, its version, to ask later for what changed.
 */
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { layoutPath } from "@kinquiria/core";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { type InboxDraft, ingest, MAX_ASSET_BYTES } from "@kinquiria/library";
import { domainAsync, refusal } from "./errors.js";
import type { Methods } from "./methods.js";

type Places = Methods["library.zotero.places"]["result"];
type Place = Extract<Places, { state: "ready" }>["places"][number];
type Read = Methods["library.zotero.read"];
type Json = Readonly<Record<string, unknown>>;

/** Where Zotero listens, unless the person changed its port. */
const ORIGIN = "http://127.0.0.1:23119";
const PLACE = /^(users\/0|groups\/\d+)(?:\/collections\/([A-Z0-9]{8}))?$/;
/** Zotero makes the text of every reference for one answer, so a large library takes its time. */
const PATIENCE_MS = 120_000;
/** How many documents, with their PDFs, are in memory at once. */
const AT_ONCE = 20;
type Query = readonly (readonly [name: string, value: string])[];
/** Files and notes that belong to no reference are left where they are. */
const REFERENCES: Query = [
  ["itemType", "-attachment"],
  ["itemType", "-note"],
];

interface Seen {
  /** By instance of Zotero and place: the versions of one say nothing about another. */
  readonly [key: string]: { readonly version: number; readonly at: string };
}

export function createZotero(options: {
  readonly projectDir: string;
  readonly env: NodeJS.ProcessEnv;
  readonly now: () => Date;
  /** Keeps documents to review for a library, and says which were there already. */
  readonly hold: (
    libraryId: string,
    drafts: readonly InboxDraft[],
  ) => { documentIds: readonly string[]; existing: number };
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
  const count = async (place: string, query: Query = []) => {
    const response = await get(`${place}/items/top`, [...REFERENCES, ...query, ["format", "keys"]]);
    const keys = (await response.text()).split("\n").filter((line) => line.trim() !== "");
    return { references: keys.length, instance: instance(response) };
  };

  async function places(): Promise<Places> {
    try {
      const known = await seen();
      const groups = (await list("users/0/groups")).map((group) => ({
        id: `groups/${String(group.id)}`,
        name: textOf(object(group.data).name) ?? String(group.id),
      }));
      const found: Place[] = [];
      for (const { id, name } of [{ id: "users/0", name: "" }, ...groups]) {
        const add = async (at: string, called: string, depth: number) => {
          const all = await count(at);
          const last = known[`${all.instance} ${at}`];
          const changed =
            last === undefined
              ? undefined
              : (await count(at, [["since", String(last.version)]])).references;
          found.push({
            id: at,
            name: called,
            depth,
            references: all.references,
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

  /** The address of the first PDF of each reference of a library of Zotero, by the key of the reference. */
  async function pdfsOf(library: string): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    for (const item of await list(`${library}/items`, [["itemType", "attachment"]])) {
      const { parentItem, contentType } = object(item.data);
      if (typeof parentItem !== "string" || contentType !== "application/pdf") continue;
      if (!found.has(parentItem)) found.set(parentItem, `${library}/items/${String(item.key)}`);
    }
    return found;
  }

  async function bytesOf(attachment: string): Promise<Buffer | undefined> {
    const address = (await (await get(`${attachment}/file/view/url`)).text()).trim();
    if (!address.startsWith("file:")) return undefined;
    const file = fileURLToPath(address);
    const found = await stat(file).catch(() => undefined);
    if (!found?.isFile() || found.size > MAX_ASSET_BYTES) return undefined;
    const bytes = await readFile(file);
    // What answers on this port says which file to copy: only a PDF is taken from it.
    return bytes.subarray(0, 1024).includes("%PDF-") ? bytes : undefined;
  }

  async function read({ libraryId, place, what, pdfs }: Read["params"]): Promise<Read["result"]> {
    const [, library, collection] = PLACE.exec(place) ?? [];
    if (library === undefined) throw refusal("not_found", "Zotero has no such place.");
    const response = await get(`${place}/items/top`, [
      ...REFERENCES,
      ...(what === "changed" ? await since(place) : []),
      ["format", "json"],
      ["include", "data,csljson"],
    ]);
    const version = Number(response.headers.get("Last-Modified-Version"));
    const items = (await response.json()) as Json[];
    const source = `Zotero, ${await nameOf(library, collection)}`;
    const files = pdfs && items.length > 0 ? await pdfsOf(library) : new Map<string, string>();
    const done = { documents: 0, alreadyInInbox: 0, pdfs: 0, withoutPdf: [] as string[] };
    for (let from = 0; from < items.length; from += AT_ONCE) {
      const drafts: InboxDraft[] = [];
      for (const item of items.slice(from, from + AT_ONCE)) {
        const ingested = ingest("csl-json", JSON.stringify([entryOf(item)]), { inputName: source });
        const [entry] = ingested.entries;
        if (entry === undefined) continue;
        const attachment = files.get(String(item.key));
        const bytes = attachment === undefined ? undefined : await bytesOf(attachment);
        if (bytes !== undefined) done.pdfs++;
        else if (attachment !== undefined)
          done.withoutPdf.push(entry.fields.title ?? String(item.key));
        drafts.push({
          format: "csl-json",
          source,
          libraryId,
          adapterVersion: ingested.adapterVersion,
          payloadHash: ingested.payloadHash,
          entry,
          ...(bytes === undefined ? {} : { bytes }),
        });
      }
      const held = options.hold(libraryId, drafts);
      done.documents += held.documentIds.length;
      done.alreadyInInbox += held.existing;
    }
    if (Number.isSafeInteger(version) && version > 0)
      writeWhole(
        seenFile,
        jsonText({
          ...(await seen()),
          [`${instance(response)} ${place}`]: { version, at: options.now().toISOString() },
        }),
      );
    return done;
  }

  async function since(place: string): Promise<Query> {
    const known = await seen();
    const last =
      known[
        `${instance(
          await get(`${place}/items/top`, [
            ["format", "keys"],
            ["limit", "1"],
          ]),
        )} ${place}`
      ];
    return last === undefined ? [] : [["since", String(last.version)]];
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
          return await read(params);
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

/**
 * The reference in CSL, as Zotero writes it, with what CSL has no place for: the tags of the person, and the key they cite it by.
 * Zotero's own address of the item is not a key to cite by, so it is kept beside it and not as its `id`.
 */
function entryOf(item: Json): Json {
  const data = object(item.data);
  const given: unknown = typeof item.csljson === "string" ? JSON.parse(item.csljson) : item.csljson;
  const { id: _address, ...csl } = object(Array.isArray(given) ? given[0] : given);
  const tags = (Array.isArray(data.tags) ? data.tags : []).flatMap(
    (tag) => textOf(object(tag).tag) ?? [],
  );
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
