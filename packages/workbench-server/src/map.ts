/**
 * The Map view's server side (ADR-0013 decisions 4, 8 and 20; #184): maps are JSON Canvas 1.0
 * files (`*.canvas`) in the project. This reads them with the notes their `file` nodes point at,
 * and saves a person's edit. Every path is confined to the project by the harness's
 * `workspacePath`. Revisions are the `sha256:…` of the file's bytes, as for the manuscript. The cards
 * the agent suggests are in `map-suggestions.ts`.
 */

import { realpathSync } from "node:fs";
import { lstat, readFile, unlink } from "node:fs/promises";
import { basename, dirname, extname, join, posix as posixPath } from "node:path";
import { layoutPath, parseNote } from "@kinquiria/core";
import { type NoteLibrary, noteFile, workspacePath } from "@kinquiria/harness";
import { createDocumentService, type DocumentService, revisionOf } from "./documents.js";
import { domainAsync, InvalidParams, refusal } from "./errors.js";
import { errno } from "./file-io.js";
import { emptyCanvas, parseCanvas, serializeCanvas, validateCanvas } from "./json-canvas.js";
import { readJson } from "./kq-artifacts.js";
import type { Methods } from "./methods.js";
import { confineToProject, type ProjectPath } from "./project-path.js";
import { createProjectScanner, defaultFolder, type ProjectScanner } from "./project-scan.js";
import { type Discard, discardTo } from "./trash.js";

const MAX_CANVAS_BYTES = 8 * 1024 * 1024;
/** A note is read this far for its title and excerpt; a long note would be wasted work. */
const NOTE_SCAN_BYTES = 64 * 1024;
const EXCERPT_CHARS = 200;

type Embed = Methods["map.read"]["result"]["embeds"][string];
type Link = Methods["map.read"]["result"]["links"][string][number];

export interface MapServiceOptions {
  readonly projectDir: string;
  /** The libraries of the project, which hold the notes it shared. */
  readonly libraries?: () => readonly NoteLibrary[];
  /** Whether a qualified library reference (`<library>:<source>`) names a source that exists. */
  readonly sourceExists: (qualifiedRef: string) => boolean;
  readonly changed: (path: string, revision: string) => void;
  /** The shared walk that finds the project's files by type; one of its own, without a cache, when absent. */
  readonly scanner?: ProjectScanner;
  /** The project's document service. Without one the service makes its own and reports saves through `changed`. */
  readonly documents?: DocumentService;
  /** Where a map that is deleted goes. Default: it is deleted for good. */
  readonly discard?: Discard;
}

const isCanvas = (path: string) => extname(path).toLowerCase() === ".canvas";

const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
  ".avif",
  ".bmp",
]);
const NOTE_EXTENSIONS = new Set([".md", ".markdown"]);
const MEDIA_TYPES: Readonly<Record<string, string>> = {
  ".tex": "application/x-tex",
  ".pdf": "application/pdf",
};

/** The YAML front matter's lines and the body after it. Only a block at the very top counts. */
export function splitFrontMatter(text: string): { front: string[]; body: string } {
  const lines = text.replace(/\r\n?/g, "\n").replace(/^﻿/, "").split("\n");
  if (lines[0]?.trimEnd() !== "---") return { front: [], body: lines.join("\n") };
  const end = lines.findIndex((line, index) => index > 0 && /^(---|\.\.\.)\s*$/.test(line));
  if (end < 0) return { front: [], body: lines.join("\n") };
  return { front: lines.slice(1, end), body: lines.slice(end + 1).join("\n") };
}

/** The `anchor` field of the front matter, a one-line scalar, with its quotes taken off. */
function anchorOf(front: readonly string[]): string | undefined {
  for (const line of front) {
    const match = /^anchor\s*:\s*(.*?)\s*$/.exec(line);
    if (match === null) continue;
    const value = (match[1] ?? "").replace(/^(["'])(.*)\1$/, "$2");
    return value === "" ? undefined : value;
  }
  return undefined;
}

/** The passage a note is anchored on, when its reference holds one. */
function quoteOf(text: string): string | undefined {
  const parsed = parseNote(text);
  if (!("note" in parsed) || parsed.note.reference.type !== "source-passage") return undefined;
  const quote = parsed.note.reference.anchor.locator.selectors.find(
    (selector) => selector.type === "TextQuoteSelector",
  );
  const exact = quote?.type === "TextQuoteSelector" ? quote.exact.replace(/\s+/g, " ").trim() : "";
  return exact === "" ? undefined : exact;
}

export function describeNote(path: string, text: string): Embed {
  const { front, body } = splitFrontMatter(text);
  let title: string | undefined;
  let fenced = false;
  const prose: string[] = [];
  for (const line of body.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
    if (heading !== null) {
      title ??= heading[1] === "" ? undefined : heading[1];
      continue;
    }
    prose.push(line);
  }
  const flat = prose
    .join(" ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const excerpt = flat.length > EXCERPT_CHARS ? `${flat.slice(0, EXCERPT_CHARS).trimEnd()}…` : flat;
  const anchor = anchorOf(front);
  const quote = quoteOf(text);
  return {
    kind: "note",
    title: title ?? basename(path, extname(path)),
    excerpt,
    ...(anchor === undefined ? {} : { anchor }),
    ...(quote === undefined ? {} : { quote }),
  };
}

const WIKILINK = /\[\[([^[\]\n]*)\]\]/g;

/** What each `[[Target]]` of a text names: the part before a `|` alias or a `#` section, trimmed; none empty. */
export function wikilinkTargets(text: string): string[] {
  return [...text.matchAll(WIKILINK)]
    .map((match) => (match[1] ?? "").split("|")[0]?.split("#")[0]?.trim() ?? "")
    .filter((target) => target !== "");
}

export function createMapService(options: MapServiceOptions) {
  const scanner = options.scanner ?? createProjectScanner({ projectDir: options.projectDir });
  const documents =
    options.documents ??
    createDocumentService({
      projectDir: options.projectDir,
      changed: (paths, revisions) => {
        for (const path of paths) options.changed(path, revisions[path] as string);
      },
    });
  const confine = (path: string): ProjectPath => {
    const place = confineToProject(options.projectDir, path, "files");
    if (!isCanvas(place.target)) throw refusal("rejected", "not a .canvas file");
    return place;
  };

  /** The file's bytes, once it is known to be a regular file small enough to hold in memory. */
  async function readBytes(target: string): Promise<Buffer> {
    try {
      const stat = await lstat(target);
      if (!stat.isFile()) throw refusal("rejected", "not a file");
      if (stat.size > MAX_CANVAS_BYTES) throw refusal("rejected", "file too large");
      return await readFile(target);
    } catch (error) {
      if (errno(error) === "ENOTDIR") throw refusal("not_found", "not found");
      throw error;
    }
  }

  const decode = (bytes: Buffer): string => {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw refusal("rejected", "not UTF-8 text");
    }
  };

  // Saves and creations touch the same files: take them one at a time.
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(operation: () => Promise<T>): Promise<T> => {
    const run = tail.then(operation, operation);
    tail = run.catch(() => undefined);
    return run;
  };

  /** What a `file` node points at. Anything unreadable, outside the project or absent is missing. */
  async function embedOf(file: string): Promise<Embed> {
    try {
      const here = workspacePath(options.projectDir, file);
      // A note the project shared is a file of a library, and keeps its address here.
      const target =
        dirname(here) === layoutPath(options.projectDir, "notes")
          ? (noteFile(options.projectDir, options.libraries?.() ?? [], basename(here))?.file ??
            here)
          : here;
      if (!(await lstat(target)).isFile()) return { kind: "missing" };
      const extension = extname(target).toLowerCase();
      if (!NOTE_EXTENSIONS.has(extension)) {
        // What was kept from a notebook has its record under the file's name.
        const record = layoutPath(
          options.projectDir,
          "keptOutputRecords",
          `${basename(target)}.artifact.json`,
        );
        const mine =
          dirname(target) === layoutPath(realpathSync(options.projectDir), "keptOutputs");
        const kept = (mine ? await readJson(record) : undefined)?.source as
          | { notebook?: unknown }
          | undefined;
        const madeIn =
          typeof kept?.notebook === "string" && kept.notebook !== ""
            ? { madeIn: kept.notebook }
            : {};
        return IMAGE_EXTENSIONS.has(extension)
          ? { kind: "image", ...madeIn }
          : {
              kind: "file",
              mediaType: MEDIA_TYPES[extension] ?? "application/octet-stream",
              ...madeIn,
            };
      }
      const head = (await readFile(target)).subarray(0, NOTE_SCAN_BYTES);
      return describeNote(here, new TextDecoder().decode(head));
    } catch {
      return { kind: "missing" };
    }
  }

  function linksOf(text: string): Link[] {
    const links: Link[] = [];
    const seen = new Set<string>();
    for (const target of wikilinkTargets(text)) {
      if (seen.has(target)) continue;
      seen.add(target);
      if (target.startsWith("ref:"))
        links.push({ target, kind: "ref", resolved: options.sourceExists(target.slice(4)) });
      // The ledger has no cheap lookup here: a claim is shown, not judged.
      else if (/^C-\d+$/.test(target))
        links.push({ target, kind: "claim", resolved: false, unchecked: true });
      else links.push({ target, kind: "other", resolved: false, unchecked: true });
    }
    return links;
  }

  async function list(): Promise<Methods["map.list"]["result"]> {
    return domainAsync(async () => {
      const root = realpathSync(options.projectDir);
      const scanned = await scanner.scan();
      const maps: Methods["map.list"]["result"]["maps"][number][] = [];
      for (const path of scanned.files.map) {
        const bytes = await readFile(join(root, path)).catch(() => undefined);
        if (bytes === undefined) continue; // Gone since the scan.
        const revision = revisionOf(bytes);
        try {
          const canvas = parseCanvas(decode(bytes));
          maps.push({
            path,
            nodes: canvas.nodes?.length ?? 0,
            edges: canvas.edges?.length ?? 0,
            revision,
          });
        } catch (error) {
          // Still listed: a map that cannot be opened is better shown than dropped.
          const problem = error instanceof Error ? error.message : "not a canvas";
          maps.push({ path, nodes: 0, edges: 0, revision, problem });
        }
      }
      return { maps, ...(scanned.truncated.map ? { truncated: true as const } : {}) };
    });
  }

  async function read(
    params: Methods["map.read"]["params"],
  ): Promise<Methods["map.read"]["result"]> {
    return domainAsync(async () => {
      const bytes = await readBytes(confine(params.path).target);
      const canvas = parseCanvas(decode(bytes));
      const embeds: Record<string, Embed> = {};
      const links: Record<string, Link[]> = {};
      for (const node of canvas.nodes ?? []) {
        if (node.type === "file" && typeof node.file === "string")
          embeds[node.id] = await embedOf(node.file);
        else if (node.type === "text" && typeof node.text === "string") {
          const found = linksOf(node.text);
          if (found.length > 0) links[node.id] = found;
        }
      }
      return { canvas, revision: revisionOf(bytes), embeds, links };
    });
  }

  function save(params: Methods["map.save"]["params"]): Promise<Methods["map.save"]["result"]> {
    const [problem] = validateCanvas(params.canvas);
    if (problem !== undefined) throw new InvalidParams(`params.canvas: ${problem}`);
    return serial(() =>
      domainAsync(async () => {
        const { target, rel } = confine(params.path);
        return documents.commit({
          rel,
          target,
          bytes: Buffer.from(serializeCanvas(params.canvas), "utf8"),
          baseRevision: params.baseRevision,
          limit: MAX_CANVAS_BYTES,
          tooLarge: () => refusal("rejected", "canvas too large"),
        });
      }),
    );
  }

  function create(
    params: Methods["map.create"]["params"],
  ): Promise<Methods["map.create"]["result"]> {
    const [problem] = params.canvas === undefined ? [] : validateCanvas(params.canvas);
    if (problem !== undefined) throw new InvalidParams(`params.canvas: ${problem}`);
    return serial(() =>
      domainAsync(async () => {
        // A path is where the person said; a bare name goes where new maps go (`locations.maps`, ADR-0067 d.5).
        if ((params.path === undefined) === (params.name === undefined))
          throw new InvalidParams("params: give a path or a name, not both");
        const { target, rel } = confine(
          params.path ?? `${defaultFolder(options.projectDir, "maps")}/${params.name}`,
        );
        const bytes = Buffer.from(serializeCanvas(params.canvas ?? emptyCanvas()), "utf8");
        if (bytes.length > MAX_CANVAS_BYTES) throw refusal("rejected", "canvas too large");
        await documents.writeNew(target, bytes);
        const revision = revisionOf(bytes);
        documents.announce(rel, revision);
        return { path: rel, revision };
      }),
    );
  }

  /**
   * A map's own file, renamed in its folder or removed. The generic `files.*` cannot: maps live in a hidden folder
   * (ADR-0067 d.4). What the map shows (notes, references, claims) is only named by it, so nothing else changes.
   */
  function existing(path: string): Promise<{ target: string; rel: string }> {
    return domainAsync(async () => {
      const place = confine(path);
      const stat = await lstat(place.target);
      if (!stat.isFile()) throw refusal("rejected", "not a map");
      return place;
    });
  }

  function rename(
    params: Methods["map.rename"]["params"],
  ): Promise<Methods["map.rename"]["result"]> {
    return serial(() =>
      domainAsync(async () => {
        const name = params.name.trim();
        if (name === "" || /[\\/]/.test(name) || name.startsWith("."))
          throw new InvalidParams("params.name: a file name, without a folder");
        const from = await existing(params.path);
        const to = confine(posixPath.join(posixPath.dirname(from.rel), `${name}.canvas`));
        const bytes = await readFile(from.target);
        const revision = revisionOf(bytes);
        if (to.rel === from.rel) return { path: from.rel, revision };
        await documents.writeNew(to.target, bytes);
        await unlink(from.target);
        documents.announce(to.rel, revision);
        documents.announce(from.rel, "absent");
        return { path: to.rel, revision };
      }),
    );
  }

  function remove({
    path,
    forGood,
  }: Methods["map.delete"]["params"]): Promise<Methods["map.delete"]["result"]> {
    return serial(() =>
      domainAsync(async () => {
        const { target, rel } = await existing(path);
        await (options.discard ?? discardTo(undefined))(target, forGood);
        documents.announce(rel, "absent");
        return {};
      }),
    );
  }

  /** The files the project's maps put on a canvas (`file` nodes), by path: the maps that name each one. */
  async function filesNamed(): Promise<ReadonlyMap<string, readonly string[]>> {
    const root = realpathSync(options.projectDir);
    const named = new Map<string, string[]>();
    for (const path of (await scanner.scan()).files.map) {
      const bytes = await readFile(join(root, path)).catch(() => undefined);
      if (bytes === undefined) continue; // Gone since the scan.
      let nodes: readonly { type?: unknown; file?: unknown }[];
      try {
        nodes = parseCanvas(decode(bytes)).nodes ?? [];
      } catch {
        continue; // A map that cannot be opened names nothing.
      }
      for (const node of nodes) {
        if (node.type !== "file" || typeof node.file !== "string") continue;
        const file = posixPath.normalize(node.file);
        named.set(file, [...(named.get(file) ?? []), path]);
      }
    }
    return named;
  }

  /** The watcher saw these project paths change: announce the `.canvas` ones that are new to us. */
  const noteChanged = (paths: readonly string[]): Promise<void> =>
    documents.noticed(paths.filter(isCanvas), options.changed);

  return { list, read, save, create, rename, delete: remove, noteChanged, filesNamed };
}
