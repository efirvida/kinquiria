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
}
export interface ZoteroLibrary {
  /** Zotero is open: when it is not, nothing answers. */
  open: boolean;
  allowed: boolean;
  items: ZoteroItem[];
  collections: { key: string; name: string; parent?: string }[];
}

export async function serveZotero(library: ZoteroLibrary) {
  const server = createServer((request, response) => {
    if (!library.open) return void request.socket.destroy();
    const { pathname, searchParams } = new URL(request.url ?? "/", "http://localhost");
    const headers = {
      "Zotero-Server-ID": "one",
      "Last-Modified-Version": String(Math.max(0, ...library.items.map((item) => item.version))),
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
    if (rest === "items" && searchParams.get("itemType") === "attachment")
      return send(
        library.items
          .filter(({ pdf }) => pdf !== undefined)
          .map(({ key }) => ({
            key: `F${key}`,
            data: { itemType: "attachment", parentItem: key, contentType: "application/pdf" },
          })),
      );
    if (rest !== "items/top") return send("Not found", 404);
    const items = library.items.filter(
      ({ version, collections = [] }) =>
        version > Number(searchParams.get("since") ?? -1) &&
        (collection === undefined || collections.includes(collection)),
    );
    if (searchParams.get("format") === "keys") return send(items.map(({ key }) => key).join("\n"));
    send(
      items.map(({ key, version, csl, tags = [], citationKey }) => ({
        key,
        version,
        data: { itemType: "journalArticle", citationKey, tags: tags.map((tag) => ({ tag })) },
        csljson: JSON.stringify([{ id: `http://zotero.org/users/0/items/${key}`, ...csl }]),
      })),
    );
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
