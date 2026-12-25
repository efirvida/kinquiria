/**
 * Annotations on a PDF, kept as anchored notes (ADR-0056, ADR-0013 decision 8): one Markdown file per
 * annotation under the project's notes folder (the layout module's `notes`), with the anchor in its front matter. The model and the
 * file format are `@kinquiria/library`'s `annotations.ts`; this is the disk side. Every path goes
 * through the harness's `workspacePath`.
 */
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { basename, extname, join, relative, sep } from "node:path";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { type NoteLibrary, publicNotesOf, workspacePath } from "@kinquiria/harness";
import {
  type AnnotationRecord,
  cleanTags,
  formatAnnotation,
  isAnnotationColor,
  parseAnnotation,
  readAnchor,
  slugOf,
  tagLabel,
  tagsProblem,
} from "@kinquiria/library";
import { domainAsync, InvalidParams, MethodError } from "./errors.js";
import type { NotedPassage } from "./ledger-service.js";
import type { Methods } from "./methods.js";
import { noteOrigin } from "./notebook-notes.js";

const MAX_NOTE_BYTES = 512 * 1024;
const MAX_FILES = 5000;
const MAX_DEPTH = 4;
const MAX_TEXT = 100_000;
const ID = /^R-[0-9a-f]{8}$/;

type PdfParams = Omit<Extract<Methods["references.create"]["params"], { from: "pdf" }>, "from">;
type Wire = Methods["annotations.list"]["result"]["annotations"][number];

export interface AnnotationsServiceOptions {
  readonly projectDir: string;
  readonly now: () => Date;
  readonly changed: () => void;
  /** The ref a reference is shown under now; default: the one the note names. */
  readonly current?: (ref: string) => string;
  /** Refuses to delete a note something uses (`notes.delete` says the same); absent, nothing is asked. */
  readonly assertUnused?: (path: string) => Promise<void>;
  /** The libraries of the project, which hold the notes it shared. */
  readonly libraries?: () => readonly NoteLibrary[];
  /** The tags a person gave, each as a note writes it (`notes-tags.ts`). */
  readonly bind?: (labels: readonly string[], held?: readonly string[]) => string[];
}

interface Found {
  readonly record: AnnotationRecord;
  readonly path: string;
  readonly file: string;
}
const posix = (path: string) => path.split(sep).join("/");

export function createAnnotationsService(options: AnnotationsServiceOptions) {
  const notesDir = () => layoutPath(options.projectDir, "notes");

  /** Every annotation file of the project, with its path relative to the project. */
  async function scan(): Promise<Found[]> {
    const root = notesDir();
    const found: Found[] = [];
    let seen = 0;
    const walk = async (dir: string, depth: number): Promise<void> => {
      let entries: import("node:fs").Dirent[];
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.name.startsWith(".")) continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (depth < MAX_DEPTH) await walk(full, depth + 1);
        } else if (entry.isFile() && extname(entry.name).toLowerCase() === ".md") {
          if (++seen > MAX_FILES) return;
          const info = await stat(full);
          if (info.size > MAX_NOTE_BYTES) continue;
          const record = parseAnnotation(await readFile(full, "utf8"));
          if (record !== undefined)
            found.push({ record, path: posix(relative(options.projectDir, full)), file: full });
        }
      }
    };
    await walk(root, 0);
    // The ones the project shared are in a library, and keep the address they had here (`note-files.ts`).
    for (const { name, file } of publicNotesOf(
      options.projectDir,
      options.libraries?.() ?? [],
      "this project",
    )) {
      const path = layoutRelative("notes", name);
      const record = parseAnnotation(await readFile(file, "utf8"));
      if (record !== undefined && !found.some((one) => one.path === path))
        found.push({ record, path, file });
    }
    return found;
  }

  /** The ref a reference is shown under: a note on one that was joined with another keeps the ref it was made with. */
  const current = options.current ?? ((ref: string) => ref);
  const wire = (record: AnnotationRecord, path: string, openAsset: string | undefined): Wire => ({
    id: record.id,
    kind: record.kind,
    author: record.author,
    created: record.created,
    updated: record.updated,
    anchor: {
      asset: record.anchor.asset,
      page: record.anchor.page,
      selectors: record.anchor.selectors.map((s) => ({ ...s })),
      rects: record.anchor.rects.map((r) => [...r]),
    },
    text: record.text,
    notePath: path,
    current: openAsset !== undefined && record.anchor.asset === openAsset,
    ...(record.ref === undefined ? {} : { ref: current(record.ref) }),
    ...(record.file === undefined ? {} : { file: record.file }),
    ...(record.color === undefined ? {} : { color: record.color }),
    ...(record.tags === undefined || record.tags.length === 0
      ? {}
      : { tags: record.tags.map(tagLabel) }),
  });

  const checkedTags = (
    tags: readonly string[] | undefined,
    held?: readonly string[],
  ): string[] | undefined => {
    if (tags === undefined) return undefined;
    const problem = tagsProblem(tags);
    if (problem !== undefined) throw new InvalidParams(`params.tags: ${problem}`);
    return cleanTags(options.bind?.(cleanTags(tags), held) ?? tags);
  };

  const one = (params: { qualifiedRef?: string; path?: string }) => {
    if ((params.qualifiedRef === undefined) === (params.path === undefined))
      throw new InvalidParams("params: give either qualifiedRef or path");
    return params.qualifiedRef === undefined
      ? { file: posix(params.path as string).replace(/^\.\//, "") }
      : { ref: params.qualifiedRef };
  };

  async function list(params: Methods["annotations.list"]["params"]) {
    const where = one(params);
    const all = await scan();
    const mine = all.filter(
      ({ record }) =>
        record.anchor.asset === params.byteHash ||
        ("ref" in where && record.ref !== undefined && current(record.ref) === where.ref) ||
        ("file" in where && record.file === where.file),
    );
    mine.sort(
      (a, b) =>
        a.record.anchor.page - b.record.anchor.page ||
        (a.record.anchor.rects[0]?.[1] ?? 0) - (b.record.anchor.rects[0]?.[1] ?? 0) ||
        a.record.created.localeCompare(b.record.created),
    );
    return { annotations: mine.map(({ record, path }) => wire(record, path, params.byteHash)) };
  }

  async function create(params: PdfParams) {
    const where = one(params);
    const anchor = readAnchor(params.anchor);
    if (anchor === undefined) throw new InvalidParams("params.anchor: not a PDF anchor");
    const text = (params.text ?? "").trim();
    if (text.length > MAX_TEXT) throw new InvalidParams("params.text: too long");
    if (params.kind === "note" && text === "")
      throw new MethodError("rejected", "a note needs text; a highlight does not");
    if (params.kind === "highlight" && text !== "")
      throw new MethodError("rejected", "a highlight has no text; make it a note");
    if (params.color !== undefined && !isAnnotationColor(params.color))
      throw new InvalidParams("params.color: one of yellow, green, blue, pink, orange");
    const tags = checkedTags(params.tags);
    // The same passage highlighted twice is one highlight: the second time answers with the first.
    if (params.kind === "highlight") {
      const placed = (at: AnnotationRecord["anchor"]) =>
        JSON.stringify([
          at.asset,
          at.page,
          at.rects,
          at.selectors.map((one) =>
            one.type === "TextQuoteSelector" ? [one.exact, one.prefix, one.suffix] : [one.value],
          ),
        ]);
      const here = placed(anchor);
      const first = (await scan()).find(
        ({ record }) =>
          record.kind === "highlight" &&
          ("ref" in where
            ? "ref" in record && record.ref === where.ref
            : "file" in record && record.file === where.file) &&
          placed(record.anchor) === here,
      );
      if (first !== undefined)
        // In another colour, it is the first one that changes colour.
        return params.color !== undefined && params.color !== first.record.color
          ? update({ id: first.record.id, color: params.color })
          : { annotation: wire(first.record, first.path, anchor.asset) };
    }
    const now = options.now().toISOString();
    const id = `R-${randomBytes(4).toString("hex")}`;
    const record: AnnotationRecord = {
      id,
      kind: params.kind,
      author: "person",
      created: now,
      updated: now,
      ...where,
      anchor,
      text,
      ...noteOrigin(options.projectDir),
      ...(params.color === undefined ? {} : { color: params.color }),
      ...(tags === undefined || tags.length === 0 ? {} : { tags }),
    };
    const stem = slugOf(
      params.title ??
        ("ref" in where ? (where.ref.split(":").pop() ?? "pdf") : basename(where.file, ".pdf")),
    );
    const name = `${stem}-p${anchor.page}-${id.slice(2)}.md`;
    const target = workspacePath(options.projectDir, layoutRelative("notes", name));
    await mkdir(notesDir(), { recursive: true });
    await writeAtomic(target, formatAnnotation(record));
    options.changed();
    return { annotation: wire(record, layoutRelative("notes", name), anchor.asset) };
  }

  async function find(id: string) {
    if (!ID.test(id)) throw new InvalidParams("params.id: not an annotation id");
    const hit = (await scan()).find((entry) => entry.record.id === id);
    if (hit === undefined) throw new MethodError("not_found", "no such annotation");
    return hit;
  }

  async function update(params: Methods["annotations.update"]["params"]) {
    const { record, path, file } = await find(params.id);
    const text = (params.text ?? record.text).trim();
    if (text.length > MAX_TEXT) throw new InvalidParams("params.text: too long");
    const kind = params.kind ?? (text === "" ? record.kind : "note");
    if (kind === "note" && text === "")
      throw new MethodError("rejected", "a note needs text; delete it to remove it");
    if (kind === "highlight" && text !== "")
      throw new MethodError("rejected", "a highlight has no text; make it a note");
    if (params.color !== undefined && !isAnnotationColor(params.color))
      throw new InvalidParams("params.color: one of yellow, green, blue, pink, orange");
    const tags = checkedTags(params.tags, record.tags);
    const anchor = params.anchor === undefined ? record.anchor : readAnchor(params.anchor);
    if (anchor === undefined) throw new InvalidParams("params.anchor: not a PDF anchor");
    const { tags: oldTags, ...rest } = record;
    const kept = tags ?? oldTags;
    const next: AnnotationRecord = {
      ...rest,
      kind,
      text,
      anchor,
      ...(params.color === undefined ? {} : { color: params.color }),
      ...(kept === undefined || kept.length === 0 ? {} : { tags: kept }),
      updated: options.now().toISOString(),
    };
    await writeAtomic(file, formatAnnotation(next));
    options.changed();
    return { annotation: wire(next, path, anchor.asset) };
  }

  async function remove(params: Methods["annotations.delete"]["params"]) {
    const { path, file } = await find(params.id);
    await options.assertUnused?.(path);
    await unlink(file);
    options.changed();
    return {};
  }

  /** The passages of library references that the project's notes and highlights are on; not a note on a whole source. */
  async function passages(): Promise<NotedPassage[]> {
    return (await scan()).flatMap(({ record: { id, ref, anchor, text }, path }) => {
      const quote = anchor.selectors.find((one) => one.type === "TextQuoteSelector")?.exact.trim();
      if (ref === undefined || (anchor.rects.length === 0 && !quote)) return [];
      return [
        {
          note: id,
          path,
          ref: current(ref),
          asset: anchor.asset,
          page: anchor.page,
          ...(quote ? { quote } : {}),
          ...(text === "" ? {} : { text }),
        },
      ];
    });
  }

  return {
    passages,
    list: (params: Methods["annotations.list"]["params"]) => domainAsync(() => list(params)),
    create: (params: PdfParams) => domainAsync(() => create(params)),
    update: (params: Methods["annotations.update"]["params"]) => domainAsync(() => update(params)),
    delete: (params: Methods["annotations.delete"]["params"]) => domainAsync(() => remove(params)),
  };
}

async function writeAtomic(target: string, text: string): Promise<void> {
  const temporary = join(join(target, ".."), `.${basename(target)}.${process.pid}.tmp`);
  await writeFile(temporary, text, "utf8");
  await rename(temporary, target);
}
