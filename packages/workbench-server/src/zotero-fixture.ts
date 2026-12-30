/** A stand-in for the interface Zotero has on this computer: the few answers of its version 3 that are read here. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";

export interface ZoteroItem {
  readonly key: string;
  readonly version: number;
  readonly csl: Readonly<Record<string, unknown>>;
  readonly tags?: readonly string[];
  readonly citationKey?: string;
  readonly collections?: readonly string[];
  /** The path of the PDF on this computer. */
  readonly pdf?: string;
  readonly notes?: readonly ZoteroNote[];
  /** Its marks, each on its PDF, as the version 11 of Zotero answers them. */
  readonly marks?: readonly ZoteroNote[];
}
/** The data of a note or a mark; `version` when it is not that of its reference. */
export interface ZoteroNote {
  readonly key: string;
  readonly version?: number;
  readonly data: Readonly<Record<string, unknown>>;
}
export interface ZoteroLibrary {
  /** Zotero is open: when it is not, nothing answers. */
  open: boolean;
  allowed: boolean;
  items: ZoteroItem[];
  /** Notes of no reference. */
  loose?: readonly ZoteroNote[];
  collections: { key: string; name: string; parent?: string }[];
}

export async function serveZotero(library: ZoteroLibrary) {
  const server = createServer((request, response) => {
    if (!library.open) return void request.socket.destroy();
    const { pathname, searchParams } = new URL(request.url ?? "/", "http://localhost");
    const headers = {
      "Zotero-Server-ID": "one",
      "Last-Modified-Version": String(
        Math.max(
          0,
          ...library.items.flatMap(({ version, notes = [], marks = [] }) => [
            version,
            ...[...notes, ...marks].map((one) => one.version ?? 0),
          ]),
          ...(library.loose ?? []).map((one) => one.version ?? 0),
        ),
      ),
    };
    const send = (body: unknown, status = 200) =>
      response
        .writeHead(status, headers)
        .end(typeof body === "string" ? body : JSON.stringify(body));
    if (!library.allowed) return send("Local API is not enabled", 403);
    const [, collection, rest = ""] =
      /^\/api\/users\/0(?:\/collections\/([A-Z0-9]{8}))?(?:\/(.*))?$/.exec(pathname) ?? [];
    if (rest === "groups") return send([]);
    const folders = library.collections.map(({ key, name, parent }) => ({
      key,
      data: { name, parentCollection: parent ?? false },
    }));
    if (rest === "collections") return send(folders);
    if (rest === "" && collection) return send(folders.find(({ key }) => key === collection) ?? {});
    const file = /^items\/F(\w+)\/file\/view\/url$/.exec(rest)?.[1];
    if (file !== undefined) {
      const { pdf } = library.items.find(({ key }) => key === file) ?? {};
      return pdf === undefined ? send("", 404) : send(pathToFileURL(pdf).href);
    }
    const kind = searchParams.get("itemType");
    // It answers them with the files of the references that are left: nothing here asks for them.
    if (kind?.startsWith("-")) return send("Not as Zotero answers", 400);
    const since = Number(searchParams.get("since") ?? -1);
    const answer = (items: readonly { readonly key: string }[]) =>
      send(searchParams.get("format") === "keys" ? items.map(({ key }) => key).join("\n") : items);
    const written = (one: ZoteroNote, itemType: string, parentItem?: string) => ({
      key: one.key,
      data: {
        itemType,
        ...(parentItem === undefined ? {} : { parentItem }),
        tags: [],
        dateAdded: "2026-03-04T05:06:07Z",
        ...one.data,
      },
    });
    const loose = (library.loose ?? []).filter(({ version = 0 }) => version > since);
    if (rest === "items" && kind === "attachment")
      return answer(
        library.items
          .filter(({ pdf }) => pdf !== undefined)
          .map(({ key }) => ({
            key: `F${key}`,
            data: { itemType: "attachment", parentItem: key, contentType: "application/pdf" },
          })),
      );
    if (rest === "items" && (kind === "note" || kind === "annotation"))
      return answer([
        ...library.items.flatMap(({ key, version, notes = [], marks = [] }) =>
          (kind === "note" ? notes : marks)
            .filter((one) => (one.version ?? version) > since)
            .map((one) => written(one, kind, kind === "note" ? key : `F${key}`)),
        ),
        ...(kind === "note" ? loose.map((one) => written(one, "note")) : []),
      ]);
    if (rest !== "items/top") return send("Not found", 404);
    const asked = ({ key }: { readonly key: string }) =>
      searchParams.get("itemKey")?.split(",").includes(key) ?? true;
    const items = library.items.filter(
      ({ key, version, collections = [] }) =>
        asked({ key }) &&
        version > since &&
        (collection === undefined || collections.includes(collection)),
    );
    answer([
      ...items.map(({ key, version, csl, tags = [], citationKey, collections = [] }) => ({
        key,
        version,
        data: {
          itemType: "journalArticle",
          citationKey,
          collections,
          tags: tags.map((tag) => ({ tag })),
        },
        csljson: JSON.stringify([{ id: `http://zotero.org/users/0/items/${key}`, ...csl }]),
      })),
      ...(collection === undefined ? loose.filter(asked).map((one) => written(one, "note")) : []),
    ]);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
