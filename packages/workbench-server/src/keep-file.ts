/**
 * A file of the project that goes into a manuscript as it is now: its bytes are kept as a result, which is what the text names, so
 * that the paper does not change when the file does. The same bytes again are the same reference; other bytes are a newer one of
 * the same place, which the manuscript says.
 */
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { isKeptFile, type Reference } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { decodeText, parseCsv, parseTable, sniffDelimiter, TABLE_SUFFIX } from "@kinquiria/formats";
import { createCameFrom } from "./came-from.js";
import { refusal } from "./errors.js";
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from "./kq-tables.js";
import type { Methods } from "./methods.js";
import {
  type FileProvenance,
  intact,
  type Kept,
  keepFile,
  listArtifacts,
  noteOrigin,
  writeNote,
} from "./notebook-notes.js";
import { confineToProject } from "./project-path.js";
import { listReferences } from "./reference-index.js";

const PICTURES: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
};
const MAX_BYTES = 64 * 1024 * 1024;

/** A table as a page prints it: the numbers apart by commas, whatever the file has. */
function tableOf(path: string, bytes: Buffer): Kept {
  const text = decodeText(bytes)?.text;
  if (text === undefined) throw refusal("rejected", "the file is not text");
  const byName = path.toLowerCase().endsWith(".tsv") ? "\t" : ",";
  const delimiter = sniffDelimiter(text, byName);
  const records = parseCsv(text, delimiter);
  const rows = records.length - 1;
  const columns = Math.max(0, ...records.map((record) => record.length));
  if (rows < 1) throw refusal("rejected", "the table has no rows yet");
  if (rows > MAX_TABLE_ROWS)
    throw refusal(
      "rejected",
      "the table has {rows} rows, and {most} is the most a page takes: it is not cut, so it cannot go into a manuscript",
      { rows, most: MAX_TABLE_ROWS },
    );
  if (columns > MAX_TABLE_COLUMNS)
    throw refusal(
      "rejected",
      "the table has {columns} columns, and {most} is the most a page takes: it is not cut, so it cannot go into a manuscript",
      { columns, most: MAX_TABLE_COLUMNS },
    );
  const cell = (value: string) =>
    /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  const csv =
    delimiter === "," ? text : `${records.map((one) => one.map(cell).join(",")).join("\n")}\n`;
  return { extension: "csv", mime: "text/csv", kind: "table", bytes: Buffer.from(csv, "utf8") };
}

/** The table of a paper that a CSV was read from, as the file beside it says. */
async function printedAt(projectDir: string, path: string) {
  try {
    const beside = path.replace(/\.[^./]+$/, TABLE_SUFFIX);
    const text = await readFile(confineToProject(projectDir, beside, "read").target, "utf8");
    return parseTable(text);
  } catch {
    return undefined;
  }
}

/** "life-by-batch" as words: "Life by batch". */
const inWords = (path: string): string => {
  const words = basename(path, extname(path))
    .replace(/[-_\s]+/g, " ")
    .trim();
  return words === "" ? basename(path) : words.charAt(0).toUpperCase() + words.slice(1);
};

export function createFileKeeper(place: {
  readonly projectDir: string;
  readonly now: () => Date;
  /** The names the notes of the project that are public have there. */
  readonly takenNotes?: () => ReadonlySet<string>;
}) {
  const { projectDir } = place;
  const named = (
    artifact: string,
    hash: string,
  ): (Reference & { type: "figure" | "table" }) | undefined =>
    listReferences(projectDir).find(
      (one): one is Reference & { type: "figure" | "table" } =>
        (one.type === "figure" || one.type === "table") &&
        one.anchor.hash === hash &&
        basename(one.anchor.artifact) === basename(artifact),
    );

  return async function keep(
    { path: asked }: Methods["manuscript.file.keep"]["params"],
    by?: "agent",
  ): Promise<Methods["manuscript.file.keep"]["result"]> {
    const { target, rel: path } = confineToProject(projectDir, asked, "read");
    const extension = extname(path).toLowerCase();
    const mime = PICTURES[extension];
    const isTable = extension === ".csv" || extension === ".tsv";
    if (mime === undefined && !isTable)
      throw refusal(
        "rejected",
        "only a CSV, a TSV, a PNG, a JPEG or an SVG can go into a manuscript",
      );
    const bytes = await readFile(target);
    if (bytes.length > MAX_BYTES)
      throw refusal("rejected", "the file is too large to go into a manuscript");
    const type = isTable ? "table" : "figure";
    // What is kept already is not copied again.
    if (isKeptFile(path)) {
      const own = named(path, contentHash(bytes));
      if (own !== undefined) return { type: own.type, reference: own.id };
    }
    const kept: Kept = isTable
      ? tableOf(path, bytes)
      : { extension: extension.slice(1), mime: mime as string, kind: "figure", bytes };
    const hash = contentHash(kept.bytes);
    const before = listArtifacts(projectDir).find(
      (one) =>
        "file" in one.source &&
        one.source.file === path &&
        one.hash === hash &&
        intact(projectDir, one),
    );
    const same = before && named(before.file, hash);
    if (same !== undefined) return { type, reference: same.id };
    const printed = isTable ? await printedAt(projectDir, path) : undefined;
    const came = createCameFrom({ projectDir }).of(path);
    const source: FileProvenance = {
      file: path,
      ...(came === undefined || came.revision !== contentHash(bytes) ? {} : { came }),
      ...(printed === undefined
        ? {}
        : {
            figure: printed.source.name,
            work: printed.source.work,
            ...(printed.source.ref === undefined ? {} : { ref: printed.source.ref }),
          }),
    };
    const artifact =
      before ??
      (await keepFile(projectDir, {
        kept,
        source,
        data: [{ path, hash: contentHash(bytes), bytes: bytes.length }],
        now: place.now(),
      }));
    const reference = `R-${randomBytes(4).toString("hex")}`;
    await writeNote(
      projectDir,
      {
        id: reference,
        title: printed?.caption?.replace(/\s+/g, " ").trim() || inWords(path),
        text: "",
        tags: [],
        file: { path, artifact, ...(isTable ? { csv: kept.bytes.toString("utf8") } : {}) },
        now: place.now(),
        origin: noteOrigin(projectDir),
        from: "files",
        ...(by === undefined ? {} : { by }),
      },
      place.takenNotes?.(),
    );
    return { type, reference };
  };
}
