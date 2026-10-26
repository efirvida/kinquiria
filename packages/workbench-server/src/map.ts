/**
 * The Map view's server side (ADR-0013 decisions 4, 8 and 20; #184): maps are JSON Canvas 1.0
 * files (`*.canvas`) in the project. This reads them with the notes their `file` nodes point at,
 * and saves a person's edit. Every path is confined to the project by the harness's
 * `workspacePath`. Revisions are the `sha256:…` of the file's bytes, as for the manuscript. Agent
 * proposals for map nodes are not built here.
 */
import { createHash, randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { link, lstat, mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { basename, extname, join, relative, sep } from "node:path";
import { workspacePath } from "@gentle-science/harness";
import { domainAsync, InvalidParams, MethodError } from "./errors.js";
import { emptyCanvas, parseCanvas, serializeCanvas, validateCanvas } from "./json-canvas.js";
import type { Methods } from "./methods.js";

const MAX_CANVAS_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 1000;
/** A note is read this far for its title and excerpt; a long note would be wasted work. */
const NOTE_SCAN_BYTES = 64 * 1024;
const EXCERPT_CHARS = 200;

type Embed = Methods["map.read"]["result"]["embeds"][string];
type Link = Methods["map.read"]["result"]["links"][string][number];

export interface MapServiceOptions {
  readonly projectDir: string;
  /** Whether a qualified library reference (`<library>:<source>`) names a source that exists. */
  readonly sourceExists: (qualifiedRef: string) => boolean;
  readonly changed: (path: string, revision: string) => void;
}

const posix = (path: string) => path.split(sep).join("/");
const isCanvas = (path: string) => extname(path).toLowerCase() === ".canvas";
const hiddenName = (name: string) => name.startsWith(".") || name === "node_modules";
const errno = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;
const revisionOf = (bytes: Buffer) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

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
function splitFrontMatter(text: string): { front: string[]; body: string } {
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

function describeNote(path: string, text: string): Embed {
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
  const flat = prose.join(" ").replace(/\s+/g, " ").trim();
  const excerpt = flat.length > EXCERPT_CHARS ? `${flat.slice(0, EXCERPT_CHARS).trimEnd()}…` : flat;
  const anchor = anchorOf(front);
  return {
    kind: "note",
    title: title ?? basename(path, extname(path)),
    excerpt,
    ...(anchor === undefined ? {} : { anchor }),
  };
}

const WIKILINK = /\[\[([^[\]\n]*)\]\]/g;

export function createMapService(options: MapServiceOptions) {
  const confine = (path: string): { target: string; rel: string } => {
    if (path.includes("\0")) throw new InvalidParams("path must not contain a NUL byte");
    const root = realpathSync(options.projectDir);
    const target = workspacePath(options.projectDir, path);
    if (!isCanvas(target)) throw new MethodError("rejected", "not a .canvas file");
    return { target, rel: posix(relative(root, target)) };
  };

  /** The file's bytes, once it is known to be a regular file small enough to hold in memory. */
  async function readBytes(target: string): Promise<Buffer> {
    try {
      const stat = await lstat(target);
      if (!stat.isFile()) throw new MethodError("rejected", "not a file");
      if (stat.size > MAX_CANVAS_BYTES) throw new MethodError("rejected", "file too large");
      return await readFile(target);
    } catch (error) {
      if (errno(error) === "ENOTDIR") throw new MethodError("not_found", "not found");
      throw error;
    }
  }

  const decode = (bytes: Buffer): string => {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new MethodError("rejected", "not UTF-8 text");
    }
  };

  // Saves and creations touch the same files: take them one at a time.
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(operation: () => Promise<T>): Promise<T> => {
    const run = tail.then(operation, operation);
    tail = run.catch(() => undefined);
    return run;
  };

  // The revision last announced per file, so the watcher does not repeat what a save announced.
  const announced = new Map<string, string>();
  const announce = (path: string, revision: string) => {
    announced.set(path, revision);
    options.changed(path, revision);
  };

  /** What a `file` node points at. Anything unreadable, outside the project or absent is missing. */
  async function embedOf(file: string): Promise<Embed> {
    try {
      const target = workspacePath(options.projectDir, file);
      if (!(await lstat(target)).isFile()) return { kind: "missing" };
      const extension = extname(target).toLowerCase();
      if (IMAGE_EXTENSIONS.has(extension)) return { kind: "image" };
      if (!NOTE_EXTENSIONS.has(extension))
        return { kind: "file", mediaType: MEDIA_TYPES[extension] ?? "application/octet-stream" };
      const head = (await readFile(target)).subarray(0, NOTE_SCAN_BYTES);
      return describeNote(target, new TextDecoder().decode(head));
    } catch {
      return { kind: "missing" };
    }
  }

  function linksOf(text: string): Link[] {
    const links: Link[] = [];
    const seen = new Set<string>();
    for (const match of text.matchAll(WIKILINK)) {
      const target = (match[1] ?? "").split("|")[0]?.split("#")[0]?.trim() ?? "";
      if (target === "" || seen.has(target)) continue;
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
      const rows: Methods["map.list"]["result"][number][] = [];
      const walk = async (dir: string): Promise<void> => {
        for (const dirent of await readdir(dir, { withFileTypes: true })) {
          if (rows.length >= MAX_FILES) return;
          if (hiddenName(dirent.name)) continue;
          // Symlinks are neither listed nor followed: nothing here can lead out of the project.
          const full = join(dir, dirent.name);
          if (dirent.isDirectory()) await walk(full);
          else if (dirent.isFile() && isCanvas(dirent.name)) {
            const bytes = await readFile(full);
            const path = posix(relative(root, full));
            const revision = revisionOf(bytes);
            try {
              const canvas = parseCanvas(decode(bytes));
              rows.push({
                path,
                nodes: canvas.nodes?.length ?? 0,
                edges: canvas.edges?.length ?? 0,
                revision,
              });
            } catch (error) {
              // Still listed: a map that cannot be opened is better shown than dropped.
              const problem = error instanceof Error ? error.message : "not a canvas";
              rows.push({ path, nodes: 0, edges: 0, revision, problem });
            }
          }
        }
      };
      await walk(root);
      return rows.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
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
        const bytes = Buffer.from(serializeCanvas(params.canvas), "utf8");
        if (bytes.length > MAX_CANVAS_BYTES) throw new MethodError("rejected", "canvas too large");
        const current = revisionOf(await readBytes(target));
        if (current !== params.baseRevision)
          throw new MethodError("conflict", "the file changed since it was read", {
            revision: current,
          });
        // A temporary file beside the target, then a rename: a reader sees the old file or the new.
        const mode = (await lstat(target)).mode & 0o777;
        const temporary = `${target}.${randomUUID()}.tmp`;
        try {
          await writeFile(temporary, bytes, { flag: "wx", mode });
          await rename(temporary, target);
        } catch (error) {
          await unlink(temporary).catch(() => undefined);
          throw error;
        }
        const revision = revisionOf(bytes);
        announce(rel, revision);
        return { revision };
      }),
    );
  }

  function create(
    params: Methods["map.create"]["params"],
  ): Promise<Methods["map.create"]["result"]> {
    return serial(() =>
      domainAsync(async () => {
        const { target, rel } = confine(params.path);
        const bytes = Buffer.from(serializeCanvas(emptyCanvas()), "utf8");
        try {
          await mkdir(join(target, ".."), { recursive: true });
        } catch (error) {
          if (errno(error) === "ENOTDIR" || errno(error) === "EEXIST")
            throw new MethodError("rejected", "a parent of the path is not a folder");
          throw error;
        }
        // Written whole beside the target and linked in: the name appears complete, or not at all,
        // and an existing file is never replaced.
        const temporary = `${target}.${randomUUID()}.tmp`;
        try {
          await writeFile(temporary, bytes, { flag: "wx" });
          await link(temporary, target);
        } catch (error) {
          if (errno(error) === "EEXIST") throw new MethodError("rejected", "already exists");
          throw error;
        } finally {
          await unlink(temporary).catch(() => undefined);
        }
        const revision = revisionOf(bytes);
        announce(rel, revision);
        return { revision };
      }),
    );
  }

  /** The watcher saw these project paths change: announce the `.canvas` ones that are new to us. */
  async function noteChanged(paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      if (!isCanvas(path) || path.split("/").some(hiddenName)) continue;
      try {
        const { target, rel } = confine(path);
        const revision = await readFile(target).then(revisionOf, (error: unknown) => {
          if (errno(error) === "ENOENT") return "absent";
          throw error;
        });
        if (announced.get(rel) !== revision) announce(rel, revision);
      } catch {
        // Outside the project, a symlink, unreadable: not ours to announce.
      }
    }
  }

  return { list, read, save, create, noteChanged };
}
