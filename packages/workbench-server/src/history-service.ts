/** The versions of the texts as the window asks for them (ADR-0086): which files a manuscript has, and going back to one. */
import { readFile, stat } from "node:fs/promises";
import { extname, posix } from "node:path";
import { workspacePath } from "@kinquiria/harness";
import { collectCitations } from "./citations-scan.js";
import type { DocumentService } from "./documents.js";
import { revisionOf } from "./documents.js";
import { refusal } from "./errors.js";
import type { History, NamedVersion, OwnName } from "./history.js";
import { figureChoices } from "./kq-references.js";
import type { Methods } from "./methods.js";

type Params<M extends keyof Methods> = Methods[M]["params"];
type Result<M extends keyof Methods> = Methods[M]["result"];

const MAX_FILE = 64 * 1024 * 1024;
const FIGURES = [".pdf", ".png", ".jpg", ".jpeg", ".eps", ".svg"];
const GRAPHICS = /\\includegraphics\s*(?:<[^>]*>)?\s*(?:\[[^\]]*\])?\s*\{([^{}]+)\}/g;
const isTex = (path: string) => /\.tex$/i.test(path);

export interface ManuscriptFiles {
  readonly texts: readonly string[];
  readonly bibliographies: readonly string[];
  readonly figures: readonly string[];
}

export function createHistoryService(options: {
  readonly projectDir: string;
  readonly history: History;
  readonly documents: () => DocumentService;
  /** The manuscript `path` belongs to. */
  readonly rootOf: (path: string) => Promise<string>;
}) {
  const { history, projectDir } = options;
  const isFile = async (path: string): Promise<boolean> => {
    try {
      const found = await stat(workspacePath(projectDir, path));
      return found.isFile() && found.size <= MAX_FILE;
    } catch {
      return false; // Not there, or outside the project.
    }
  };
  const firstOf = async (paths: readonly string[]): Promise<string | undefined> => {
    for (const path of paths) if (await isFile(path)) return path;
    return undefined;
  };

  /** What a manuscript is made of: its texts, its bibliographies and the figures it names. */
  async function filesOf(path: string): Promise<ManuscriptFiles> {
    if (!isTex(path)) return { texts: [path], bibliographies: [], figures: [] };
    const root = await options.rootOf(path);
    const folder = posix.dirname(root);
    const found = await collectCitations(projectDir, workspacePath(projectDir, root));
    const at = (name: string) => posix.normalize(posix.join(folder, name));
    const bibliographies = new Set<string>();
    for (const name of found.bibliographies) {
      const file = await firstOf([at(name.endsWith(".bib") ? name : `${name}.bib`)]);
      if (file) bibliographies.add(file);
    }
    const figures = new Set<string>();
    for (const text of found.files) {
      const source = await readFile(workspacePath(projectDir, text), "utf8");
      for (const [, name = ""] of source.replace(/(?<!\\)%.*/g, "").matchAll(GRAPHICS)) {
        const base = at(name.trim());
        const file = await firstOf(extname(base) ? [base] : FIGURES.map((end) => base + end));
        if (file) figures.add(file);
      }
    }
    // Those kept from a notebook or a script are named by their reference.
    const kept = new Set(found.macros.map(({ argument }) => argument));
    if (kept.size > 0)
      for (const { id, artifact } of await figureChoices(projectDir))
        if (kept.has(id) && (await isFile(artifact))) figures.add(artifact);
    return { texts: found.files, bibliographies: [...bibliographies], figures: [...figures] };
  }

  const bytesNow = (path: string) => readFile(workspacePath(projectDir, path));
  async function keep(
    path: string,
    as: { readonly name: string } | { readonly own: OwnName },
  ): Promise<NamedVersion> {
    const { texts, bibliographies, figures } = await filesOf(path);
    const all = [...new Set([path, ...texts, ...bibliographies, ...figures])];
    return history.name(
      await Promise.all(all.map(async (one) => ({ path: one, bytes: await bytesNow(one) }))),
      as,
    );
  }

  return {
    filesOf,
    keep,
    async list({ path }: Params<"history.list">): Promise<Result<"history.list">> {
      const { versions, named, problem } = await history.list(path);
      return {
        versions: versions.map(({ id, at, by, added, removed }) => ({
          id,
          at,
          by: [...by],
          added,
          removed,
        })),
        named: named.map(({ id, at, name, own, files }) => ({
          id,
          at,
          files: files.length,
          ...(name === undefined ? {} : { name }),
          ...(own === undefined ? {} : { own }),
        })),
        ...(problem === undefined ? {} : { problem }),
      };
    },
    async read({ path, id }: Params<"history.read">): Promise<Result<"history.read">> {
      return { text: (await history.read(path, id)).toString("utf8") };
    },
    async covers({ path }: Params<"history.covers">): Promise<Result<"history.covers">> {
      const { texts, bibliographies, figures } = await filesOf(path);
      return {
        texts: texts.length,
        bibliographies: bibliographies.length,
        figures: figures.length,
      };
    },
    async name({ path, name, id }: Params<"history.name">): Promise<Result<"history.name">> {
      if (id === undefined) return { id: (await keep(path, { name })).id };
      const named = await history.named(id);
      if (named !== undefined) {
        await history.rename(id, name);
        return { id };
      }
      // One of the list has the text of this file alone: the others were not kept at that moment.
      const kept = await history.name([{ path, bytes: await history.read(path, id) }], { name });
      return { id: kept.id };
    },
    async unname({ id }: Params<"history.unname">): Promise<Result<"history.unname">> {
      await history.rename(id, null);
      return {};
    },
    /** The text becomes what it was; a version with a name brings back each of its files. What was there is kept first. */
    async restore(params: Params<"history.restore">): Promise<Result<"history.restore">> {
      const { path, id, baseRevision } = params;
      const now = revisionOf(await bytesNow(path));
      if (now !== baseRevision)
        throw refusal("conflict", "the file changed since it was read", undefined, {
          revision: now,
        });
      const named = await history.named(id);
      const files = named
        ? await Promise.all(
            named.files.map(async (file) => ({
              path: file.path,
              bytes: await history.contentOf(file.content),
            })),
          )
        : [{ path, bytes: await history.read(path, id) }];
      const changed: { path: string; bytes: Buffer; before: Buffer | undefined }[] = [];
      for (const file of files) {
        const before = (await isFile(file.path)) ? await bytesNow(file.path) : undefined;
        if (before === undefined || !before.equals(file.bytes)) changed.push({ ...file, before });
      }
      const there = changed.flatMap((file) =>
        file.before === undefined ? [] : [{ path: file.path, bytes: file.before }],
      );
      if (there.length > 0) await history.name(there, { own: "before-restore" });
      const documents = options.documents();
      for (const file of changed) {
        if (file.before === undefined) await documents.createBytes(file.path, file.bytes);
        else
          await documents.commit({
            rel: file.path,
            target: workspacePath(projectDir, file.path),
            bytes: file.bytes,
            baseRevision: revisionOf(file.before),
            limit: MAX_FILE,
            tooLarge: () => refusal("rejected", "file too large"),
          });
      }
      return { files: changed.length, revision: revisionOf(await bytesNow(path)) };
    },
    async space(): Promise<Result<"history.space">> {
      return history.space();
    },
    async clear(): Promise<Result<"history.clear">> {
      await history.clear();
      return {};
    },
  };
}
export type HistoryService = ReturnType<typeof createHistoryService>;
