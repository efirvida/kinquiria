/**
 * What a notebook's cells and outputs become in the project (notebook-note-artifact.html; ADR-0043 amendment):
 *
 * - a note: a Markdown file under `notes/` that names the notebook, the cell and the run it was made from;
 * - a kept artifact: the file of an output (a figure, a table, a text) in `artifacts/`, with its content hash and
 *   its provenance in a sidecar, so that a manuscript can use the file where it is, and the hash says whether it
 *   is still what the run made.
 *
 * Neither is a claim: nothing here touches the ledger (ADR-0016). Every path is built here, from a slug, and never
 * from what a caller sends.
 */

import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, open, writeFile } from "node:fs/promises";
import { basename, join, posix } from "node:path";
import { formatNote, layoutPath, layoutRelative, type Reference } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { dashed } from "@kinquiria/core/dashed";
import { personActorId } from "@kinquiria/core/person";
import { decodeEntities } from "@kinquiria/formats";
import { listNotes, projectIdOf } from "@kinquiria/harness";
import type { NoteOrigin } from "@kinquiria/library";
import type { CameFrom } from "./came-from.js";
import type { DataRead } from "./data-read.js";
import { refusal } from "./errors.js";
import type { NbCell, NbOutput } from "./ipynb.js";
import { sourceText } from "./ipynb.js";
import { namesNow } from "./renames.js";

export const joined = (value: unknown): string | undefined =>
  typeof value === "string"
    ? value
    : Array.isArray(value) && value.every((part) => typeof part === "string")
      ? value.join("")
      : undefined;

/** A file name made of what a person typed: lower-case ASCII, digits and single dashes. */
export const slug = (text: string, fallback: string): string => dashed(text, fallback, 60);

/** The first table of an HTML string as CSV (pandas writes plain `<table>`s): its text, and nothing else. */
export function tableCsv(html: string): string | undefined {
  const table = /<table[\s\S]*?<\/table>/i.exec(html)?.[0];
  if (table === undefined) return undefined;
  const rows = [...table.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((row) =>
    [...row[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((cell) =>
      decodeEntities((cell[1] ?? "").replace(/<[^>]*>/g, ""))
        .replace(/\s+/g, " ")
        .trim(),
    ),
  );
  if (rows.length === 0) return undefined;
  const quote = (value: string) =>
    /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  return `${rows.map((row) => row.map(quote).join(",")).join("\n")}\n`;
}

/** What an output can be kept as: its file name extension, its media type, and its bytes. */
export interface Kept {
  readonly extension: string;
  readonly mime: string;
  readonly kind: "figure" | "table" | "text";
  readonly bytes: Buffer;
}

export function keepable(output: NbOutput): Kept | undefined {
  if (output.output_type === "stream")
    return {
      extension: "txt",
      mime: "text/plain",
      kind: "text",
      bytes: Buffer.from(joined(output.text) ?? "", "utf8"),
    };
  if (output.output_type === "error") return undefined;
  const data = output.data as Readonly<Record<string, unknown>>;
  const png = joined(data["image/png"])?.replace(/\s+/g, "");
  if (png !== undefined && /^[A-Za-z0-9+/]+={0,2}$/.test(png))
    return {
      extension: "png",
      mime: "image/png",
      kind: "figure",
      bytes: Buffer.from(png, "base64"),
    };
  const svg = joined(data["image/svg+xml"]);
  if (svg !== undefined)
    return {
      extension: "svg",
      mime: "image/svg+xml",
      kind: "figure",
      bytes: Buffer.from(svg, "utf8"),
    };
  const csv = tableCsv(joined(data["text/html"]) ?? "");
  if (csv !== undefined)
    return { extension: "csv", mime: "text/csv", kind: "table", bytes: Buffer.from(csv, "utf8") };
  const plain = joined(data["text/plain"]);
  if (plain !== undefined)
    return {
      extension: "txt",
      mime: "text/plain",
      kind: "text",
      bytes: Buffer.from(plain, "utf8"),
    };
  return undefined;
}

interface MadeIn {
  readonly output: number;
  readonly environment?: string;
  readonly lockDigest?: string;
}
/** Where a kept output came from: a cell of a notebook, or a run of a script (ADR-0073). */
export interface CellProvenance extends MadeIn {
  readonly notebook: string;
  readonly cellIndex: number;
  readonly cellId?: string;
  readonly executionCount?: number;
}
export interface ScriptProvenance extends MadeIn {
  /** The script; absent for code typed in the console. */
  readonly script?: string;
  /** The run, by its number in the project's record. */
  readonly run?: number;
}
/** A figure somebody printed, that a table was read from (ADR-0082). */
export interface ChartProvenance {
  readonly chart: string;
  /** "Figure 5", and the work it is in. */
  readonly figure: string;
  readonly work: string;
  /** The library's source. */
  readonly ref?: string;
}
/** A figure of several panels (ADR-0088), and the pictures that were in it. */
export interface ComposedProvenance {
  readonly composed: string;
  readonly panels: readonly { readonly path: string; readonly hash: string }[];
}
/** A file of the project as it was when it went into a manuscript. */
export interface FileProvenance {
  readonly file: string;
  /** Of a table read from a page: "Table 2", the work it is in, and the library's source. */
  readonly figure?: string;
  readonly work?: string;
  readonly ref?: string;
  /** Of one that was copied from another computer, as it was known when it was kept. */
  readonly came?: CameFrom;
}
/** Where an analysis of another computer is: its files have paths of there, and none of them is of the project. */
export interface There {
  readonly computer: string;
  readonly folder: string;
  readonly modules?: readonly string[];
}
/** What was drawn or printed in a folder of another computer (ADR-0108, decision 20). */
export interface FarProvenance {
  readonly there: There & {
    /** The notebook or the script, in that folder; absent for code typed in the console. */
    readonly path?: string;
  };
  readonly output: number;
  readonly cellIndex?: number;
  readonly cellId?: string;
  readonly executionCount?: number;
}
export type Provenance =
  | CellProvenance
  | ScriptProvenance
  | ChartProvenance
  | ComposedProvenance
  | FileProvenance
  | FarProvenance;

/** "forces.ipynb, cell 2, campus-cluster". */
export const farWords = ({ there, cellIndex }: Omit<FarProvenance, "output">): string =>
  [
    there.path === undefined ? undefined : posix.basename(there.path),
    cellIndex === undefined ? undefined : `cell ${cellIndex + 1}`,
    there.computer,
  ]
    .filter((part) => part !== undefined)
    .join(", ");

/** The kept outputs that came from a notebook's cells. */
export const fromCell = (
  record: ArtifactRecord,
): record is ArtifactRecord & { readonly source: CellProvenance } => "notebook" in record.source;

export interface ArtifactRecord {
  readonly schemaVersion: 1;
  readonly name: string;
  readonly file: string;
  readonly kind: "figure" | "table" | "text";
  readonly mime: string;
  readonly bytes: number;
  /** `sha256:` and 64 hex digits of the file. */
  readonly hash: string;
  readonly createdAt: string;
  readonly source: Provenance;
  /** The files its analysis had read, as they were (ADR-0094); absent in what was kept before that was written down. */
  readonly data?: readonly DataRead[];
}

/** What made it, under the name that it has now. */
const sourceNow = (source: Provenance, now: (path: string) => string): Provenance =>
  "there" in source
    ? source
    : "notebook" in source
      ? { ...source, notebook: now(source.notebook) }
      : "script" in source && source.script !== undefined
        ? { ...source, script: now(source.script) }
        : source;

/** The project's kept artifacts, as their sidecars say, in name order. */
export function listArtifacts(projectDir: string): ArtifactRecord[] {
  const dir = layoutPath(projectDir, "keptOutputRecords");
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((name) => name.endsWith(".artifact.json"));
  } catch {
    return [];
  }
  const now = namesNow(projectDir);
  const records: ArtifactRecord[] = [];
  for (const name of names.sort()) {
    try {
      const record = JSON.parse(readFileSync(join(dir, name), "utf8")) as ArtifactRecord;
      if (
        record.schemaVersion === 1 &&
        typeof record.file === "string" &&
        // A name in the folder of the kept files. A record may come with somebody else's project, and it reaches no further.
        record.file === basename(record.file) &&
        record.file !== ".." &&
        typeof record.hash === "string"
      )
        records.push({
          ...record,
          source: sourceNow(record.source, (path) => now(path, record.createdAt)),
        });
    } catch {
      /* a damaged sidecar is not an artifact */
    }
  }
  return records.sort((a, b) => a.name.localeCompare(b.name));
}

/** Whether the file still has the bytes it was kept with. */
export function intact(projectDir: string, record: ArtifactRecord): boolean {
  try {
    return (
      contentHash(readFileSync(layoutPath(projectDir, "keptOutputs", record.file))) === record.hash
    );
  } catch {
    return false;
  }
}

/** A name that `stemFor` makes, and not words of a person: it says which cell, and nothing of what is seen. */
export const isMadeName = (name: string): boolean =>
  /-(?:cell-\d+-output-\d+|plot)(?:-\d+)?$/.test(name);

/** The stem a kept output gets: the person's name, or the notebook, cell and output it came from. */
export function stemFor(name: string | undefined, source: Provenance): string {
  const of = (path: string) => path.replace(/^.*\//, "").replace(/\.\w+$/, "");
  const inCell = (path: string, cellIndex: number, output: number) =>
    `${of(path)}-cell-${cellIndex + 1}-output-${output + 1}`;
  const made =
    "there" in source
      ? source.cellIndex === undefined
        ? `${of(source.there.path ?? "console")}-plot`
        : inCell(source.there.path ?? "", source.cellIndex, source.output)
      : "notebook" in source
        ? inCell(source.notebook, source.cellIndex, source.output)
        : "chart" in source
          ? of(source.chart.replace(/\.chart\.json$/i, ".json"))
          : "composed" in source
            ? of(source.composed)
            : "file" in source
              ? of(source.file)
              : `${of(source.script ?? "console")}-plot`;
  return slug(name ?? "", slug(made, "output"));
}

/** The file an output would be kept as now (the first of its name that is free), for the person to see before they keep it. */
export function candidateFile(projectDir: string, stem: string, extension: string): string {
  for (let attempt = 1; attempt < 1000; attempt++) {
    const file = `${attempt === 1 ? stem : `${stem}-${attempt}`}.${extension}`;
    if (!existsSync(layoutPath(projectDir, "keptOutputs", file))) return file;
  }
  return `${stem}.${extension}`;
}

/** What a candidate looks like before it is kept: its file name, kind, size and hash. */
export function describeCandidate(projectDir: string, output: NbOutput, source: Provenance) {
  const kept = keepable(output);
  if (kept === undefined || kept.kind === "text") return undefined;
  return {
    file: candidateFile(projectDir, stemFor(undefined, source), kept.extension),
    kind: kept.kind,
    mime: kept.mime,
    bytes: kept.bytes.length,
    hash: contentHash(kept.bytes),
  };
}

/** Keeps an output as a file with its hash and where it came from. */
export async function keepArtifact(
  projectDir: string,
  input: {
    readonly output: NbOutput;
    readonly name?: string;
    readonly source: Provenance;
    readonly data?: readonly DataRead[];
    readonly now: Date;
  },
): Promise<ArtifactRecord> {
  const kept = keepable(input.output);
  if (kept === undefined) throw refusal("rejected", "this output has nothing to keep as a file");
  return keepFile(projectDir, { ...input, kept });
}

/** The same for what is a file already; a name taken gets `-2`, `-3`… */
export async function keepFile(
  projectDir: string,
  input: {
    readonly kept: NonNullable<ReturnType<typeof keepable>>;
    readonly name?: string;
    readonly source: Provenance;
    readonly data?: readonly DataRead[];
    readonly now: Date;
  },
): Promise<ArtifactRecord> {
  const { kept } = input;
  const dir = layoutPath(projectDir, "keptOutputs");
  const recordsDir = layoutPath(projectDir, "keptOutputRecords");
  await mkdir(dir, { recursive: true });
  await mkdir(recordsDir, { recursive: true });
  const base = stemFor(input.name, input.source);
  for (let attempt = 1; attempt < 1000; attempt++) {
    const stem = attempt === 1 ? base : `${base}-${attempt}`;
    const file = `${stem}.${kept.extension}`;
    const side = `${stem}.${kept.extension}.artifact.json`;
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    try {
      // `wx`: never over another artifact's file.
      handle = await open(join(dir, file), "wx");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
      throw error;
    }
    try {
      await handle.writeFile(kept.bytes);
    } finally {
      await handle.close();
    }
    const record: ArtifactRecord = {
      schemaVersion: 1,
      name: stem,
      file,
      kind: kept.kind,
      mime: kept.mime,
      bytes: kept.bytes.length,
      hash: contentHash(kept.bytes),
      createdAt: input.now.toISOString(),
      source: input.source,
      ...(input.data === undefined || input.data.length === 0 ? {} : { data: input.data }),
    };
    await writeFile(join(recordsDir, side), `${JSON.stringify(record, null, 2)}\n`);
    return record;
  }
  throw refusal("rejected", "too many artifacts of that name");
}

/** The id a kept figure or table has while no note is about it; the first note made about it takes it. */
export const keptId = ({ file, hash }: Pick<ArtifactRecord, "file" | "hash">): string =>
  `R-${contentHash(`${file}\n${hash}`).slice("sha256:".length, "sha256:".length + 8)}`;

/** A kept figure or table as the reference it is before any note: what the pickers list and the text can name. */
export function keptReference(projectDir: string, record: ArtifactRecord): Reference | undefined {
  const { source, kind } = record;
  if (kind === "text") return undefined;
  return {
    id: keptId(record),
    type: kind,
    created: record.createdAt,
    title: record.name,
    origin: { by: "person", ...noteOrigin(projectDir), from: "analysis" },
    anchor: {
      artifact: layoutRelative("keptOutputs", record.file),
      hash: record.hash,
      ...("there" in source
        ? {}
        : "chart" in source
          ? { chart: source.chart }
          : "composed" in source
            ? { composed: source.composed }
            : "file" in source
              ? { file: source.file }
              : "notebook" in source
                ? {
                    notebook: source.notebook,
                    cell: source.cellId ?? `index:${source.cellIndex + 1}`,
                    ...(source.executionCount === undefined ? {} : { run: source.executionCount }),
                    output: source.output,
                  }
                : {
                    ...(source.script === undefined ? {} : { script: source.script }),
                    ...(source.run === undefined ? {} : { run: source.run }),
                  }),
    },
  };
}

/** The figure of a script's run a note is about, kept as a file. */
export interface ScriptNoteAnchor {
  readonly script?: string;
  readonly run?: number;
  readonly output: NbOutput;
  readonly artifact: ArtifactRecord;
}

/** What a note is made of: the person's words, and the notebook's cell or output, or the script's plot, it is anchored on. */
export interface NoteInput {
  readonly title: string;
  readonly text: string;
  readonly tags: readonly string[];
  readonly anchor?: {
    readonly notebook: string;
    readonly cell: NbCell;
    readonly cellIndex: number;
    readonly output?: NbOutput;
    readonly outputIndex?: number;
    readonly artifact?: ArtifactRecord;
    /** The notebook is not of the project: the note says it in its words, and names no file of here. */
    readonly there?: There;
  };
  readonly script?: ScriptNoteAnchor;
  /** The table read from a figure. */
  readonly chart?: {
    readonly path: string;
    readonly artifact: ArtifactRecord;
    readonly csv: string;
  };
  /** The picture of a figure of several panels. */
  readonly composed?: { readonly path: string; readonly artifact: ArtifactRecord };
  /** A file of the project, kept as it was; `csv` when it is a table. */
  readonly file?: {
    readonly path: string;
    readonly artifact: ArtifactRecord;
    readonly csv?: string;
  };
  /** A file or a web page the note is about, when it is made from no workplace. */
  readonly about?: Pick<Extract<Reference, { type: "file" | "link" }>, "type" | "anchor">;
  readonly now: Date;
  /** `R-` and eight hex digits; made when absent. */
  readonly id?: string;
  /** Who answers for the note and the project it is made in (ADR-0063). */
  readonly origin: NoteOrigin;
  /** Whose words they are; the person's when absent. */
  readonly by?: "agent";
  /** The part of the app it is made in (`origin.from`); the notebook when absent. */
  readonly from?: string;
}

/**
 * Who answers for a note made now, and in which project (ADR-0063 `origin`): the person as every library record
 * says it (`human:<os user>`), and the `project.id` of `project.yaml`, or the folder's name when the project has
 * none (or a file that cannot be read), so that a note is never written without them.
 */
export function noteOrigin(projectDir: string, person?: string): NoteOrigin {
  return {
    actor: { id: person ?? personActorId() },
    project: projectIdOf(projectDir),
  };
}

/** The reference a note is (ADR-0063): the notebook note's anchor, mapped onto core's types. */
function referenceOf(input: NoteInput, id: string): Reference {
  const base = {
    id,
    created: input.now.toISOString(),
    origin: {
      by: input.by ?? "person",
      actor: input.origin.actor,
      project: input.origin.project,
      from: input.from ?? "notebook",
    } as const,
    title: input.title,
    ...(input.tags.length === 0 ? {} : { tags: [...input.tags] }),
  };
  const anchor = input.anchor;
  if (input.script !== undefined)
    return {
      ...base,
      type: "figure",
      anchor: {
        artifact: layoutRelative("keptOutputs", input.script.artifact.file),
        hash: input.script.artifact.hash,
        ...(input.script.script === undefined ? {} : { script: input.script.script }),
        ...(input.script.run === undefined ? {} : { run: input.script.run }),
      },
    };
  if (input.chart !== undefined)
    return {
      ...base,
      type: "table",
      anchor: {
        artifact: layoutRelative("keptOutputs", input.chart.artifact.file),
        hash: input.chart.artifact.hash,
        chart: input.chart.path,
      },
    };
  if (input.composed !== undefined)
    return {
      ...base,
      type: "figure",
      anchor: {
        artifact: layoutRelative("keptOutputs", input.composed.artifact.file),
        hash: input.composed.artifact.hash,
        composed: input.composed.path,
      },
    };
  if (input.file !== undefined)
    return {
      ...base,
      type: input.file.csv === undefined ? "figure" : "table",
      anchor: {
        artifact: layoutRelative("keptOutputs", input.file.artifact.file),
        hash: input.file.artifact.hash,
        file: input.file.path,
      },
    };
  if (input.about !== undefined) return { ...base, ...input.about } as Reference;
  // No anchor: a free note, which points at nothing but its own words.
  if (anchor === undefined) return { ...base, type: "note", anchor: {} };
  // A cell without an id (nbformat < 4.5) is addressed by its position, 1-based as the legacy `cell:` line was.
  const cell = anchor.cell.id ?? `index:${anchor.cellIndex + 1}`;
  const run =
    anchor.cell.cell_type === "code" && anchor.cell.execution_count !== null
      ? anchor.cell.execution_count
      : undefined;
  const kept = anchor.artifact;
  const artifactType =
    kept === undefined
      ? undefined
      : /\.(?:png|svg)$/i.test(kept.file)
        ? "figure"
        : /\.csv$/i.test(kept.file)
          ? "table"
          : undefined;
  if (kept !== undefined && artifactType !== undefined)
    return {
      ...base,
      type: artifactType,
      anchor: {
        artifact: layoutRelative("keptOutputs", kept.file),
        hash: kept.hash,
        ...(anchor.there !== undefined
          ? {}
          : {
              notebook: anchor.notebook,
              cell,
              ...(run === undefined ? {} : { run }),
              ...(anchor.outputIndex === undefined ? {} : { output: anchor.outputIndex }),
            }),
      },
    };
  if (anchor.there !== undefined) return { ...base, type: "note", anchor: {} };
  return {
    ...base,
    type: "cell",
    anchor: { notebook: anchor.notebook, cell, ...(run === undefined ? {} : { run }) },
  };
}

/** A kept figure, as the note shows it. */
const embedded = (title: string, artifact: ArtifactRecord): string =>
  `![${title}](${posix.relative(layoutRelative("notes"), layoutRelative("keptOutputs", artifact.file))})`;

const csvBlock = (csv: string) => ["```csv", csv.replace(/\n+$/, ""), "```", ""];

/** The words below the front matter: the title, the person's words, and the code or the output. */
function bodyOf(input: NoteInput): string {
  const lines = [`# ${input.title}`, ""];
  if (input.text.trim() !== "") lines.push(input.text.trim(), "");
  const anchor = input.anchor;
  if (input.script !== undefined) lines.push(embedded(input.title, input.script.artifact), "");
  if (input.chart !== undefined) lines.push(...csvBlock(input.chart.csv));
  if (input.composed !== undefined) lines.push(embedded(input.title, input.composed.artifact), "");
  if (input.file !== undefined)
    lines.push(
      ...(input.file.csv === undefined
        ? [embedded(input.title, input.file.artifact), ""]
        : csvBlock(input.file.csv)),
    );
  if (anchor !== undefined) {
    if (anchor.there !== undefined)
      lines.push(
        `From ${farWords({ there: { ...anchor.there, path: anchor.notebook }, cellIndex: anchor.cellIndex })}.`,
        "",
      );
    if (anchor.output === undefined) {
      lines.push("```python", sourceText(anchor.cell).replace(/\n+$/, ""), "```", "");
    } else {
      const kept = keepable(anchor.output);
      if (anchor.artifact !== undefined && anchor.artifact.kind === "figure")
        lines.push(embedded(input.title, anchor.artifact), "");
      else if (kept?.kind === "table") lines.push(...csvBlock(kept.bytes.toString("utf8")));
      else if (kept?.kind === "text")
        lines.push("```text", kept.bytes.toString("utf8").replace(/\n+$/, ""), "```", "");
      else if (kept?.kind === "figure")
        lines.push("(A figure of the notebook; keep it as an artifact to embed it here.)", "");
    }
  }
  return lines.join("\n");
}

/** The note's file text, written with core's `formatNote`: the reference in the front matter, the words below. */
export function noteMarkdown(input: NoteInput): string {
  const id = input.id ?? `R-${randomBytes(4).toString("hex")}`;
  return formatNote({ reference: referenceOf(input, id), body: bodyOf(input) });
}

/** Writes the text of a note in the notes folder as `<slug of what it is called>.md`, never over another note. */
export async function writeNoteFile(
  projectDir: string,
  called: string,
  markdown: string,
  /** The names the notes of the project that are public have there: they are taken too. */
  taken: ReadonlySet<string> = new Set(),
): Promise<string> {
  const dir = layoutPath(projectDir, "notes");
  await mkdir(dir, { recursive: true });
  const base = slug(called, "note");
  for (let attempt = 1; attempt < 1000; attempt++) {
    const name = `${attempt === 1 ? base : `${base}-${attempt}`}.md`;
    if (taken.has(name) || existsSync(join(dir, name))) continue;
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    try {
      handle = await open(join(dir, name), "wx");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
      throw error;
    }
    try {
      await handle.writeFile(markdown, "utf8");
    } finally {
      await handle.close();
    }
    return layoutRelative("notes", name);
  }
  throw refusal("rejected", "too many notes of that title");
}

/** Writes a note made in a workplace. */
export async function writeNote(
  projectDir: string,
  input: NoteInput,
  taken: ReadonlySet<string> = new Set(),
): Promise<string> {
  // The first note about a kept file is the reference that file was already: a text that names it goes on naming it.
  const about =
    input.id === undefined ? (input.anchor?.artifact ?? input.script?.artifact) : undefined;
  const id = about === undefined || about.kind === "text" ? undefined : keptId(about);
  const isNew =
    id !== undefined && !listNotes(projectDir, []).some(({ reference }) => reference.id === id);
  const markdown = noteMarkdown(isNew ? { ...input, id } : input);
  return writeNoteFile(projectDir, input.title, markdown, taken);
}
