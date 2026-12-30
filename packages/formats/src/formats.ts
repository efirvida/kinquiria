/**
 * The format half of a file type that needs no I/O (ADR-0060 §1): the id, the extension table,
 * sniffing and per-format validation. The server uses it to choose and check; the app uses the
 * same ids to choose a viewer.
 */

import { isChartFile, validateChart } from "./chart-file.js";
import { isCrateFile } from "./crate-file.js";
import { decodeText } from "./encoding.js";
import { isFigureFile, validateFigure } from "./figure-file.js";

export const FORMAT_IDS = [
  "text",
  "markdown",
  "latex",
  "csv",
  "ipynb",
  "canvas",
  "chart",
  "figure",
  "crate",
  "molecule",
  "image",
  "pdf",
  "media",
  "hdf5",
  "mesh",
  "fits",
  "binary",
] as const;
export type FormatId = (typeof FORMAT_IDS)[number];

/** Formats whose content is text the person can read; anything else is bytes. */
const TEXT_LIKE: ReadonlySet<FormatId> = new Set([
  "text",
  "markdown",
  "latex",
  "csv",
  "ipynb",
  "canvas",
  "chart",
  "figure",
  "crate",
  "molecule",
]);
export const isTextFormat = (format: FormatId): boolean => TEXT_LIKE.has(format);

interface Known {
  readonly format: FormatId;
  readonly mediaType: string;
}

const kinds = (format: FormatId, entries: Record<string, string>): [string, Known][] =>
  Object.entries(entries).map(([ext, mediaType]) => [ext, { format, mediaType }]);

const BY_EXTENSION: ReadonlyMap<string, Known> = new Map([
  ...kinds("markdown", { ".md": "text/markdown", ".markdown": "text/markdown" }),
  ...kinds("latex", { ".tex": "application/x-tex" }),
  ...kinds("csv", { ".csv": "text/csv", ".tsv": "text/tab-separated-values" }),
  ...kinds("ipynb", { ".ipynb": "application/x-ipynb+json" }),
  ...kinds("canvas", { ".canvas": "application/json" }),
  ...kinds("image", {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".avif": "image/avif",
    ".bmp": "image/bmp",
  }),
  ...kinds("pdf", { ".pdf": "application/pdf" }),
  ...kinds("media", {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
    ".m4a": "audio/mp4",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".mkv": "video/x-matroska",
  }),
  ...kinds("binary", {
    ".zip": "application/zip",
    ".gz": "application/gzip",
    ".tar": "application/x-tar",
    ".parquet": "application/vnd.apache.parquet",
    ".npy": "application/x-npy",
  }),
  ...kinds("mesh", {
    ".stl": "model/stl",
    ".obj": "model/obj",
    ".ply": "model/ply",
    ".vtk": "model/vnd.vtk",
    ".vtu": "model/vnd.vtk",
    ".vtp": "model/vnd.vtk",
    ".vts": "model/vnd.vtk",
    ".vtr": "model/vnd.vtk",
    ".vti": "model/vnd.vtk",
  }),
  ...kinds("molecule", {
    ".pdb": "chemical/x-pdb",
    ".ent": "chemical/x-pdb",
    ".pdbqt": "chemical/x-pdbqt",
    ".pqr": "chemical/x-pqr",
    ".cif": "chemical/x-cif",
    ".mcif": "chemical/x-mmcif",
    ".mmcif": "chemical/x-mmcif",
    ".sdf": "chemical/x-mdl-sdfile",
    ".mol": "chemical/x-mdl-molfile",
    ".mol2": "chemical/x-mol2",
    ".xyz": "chemical/x-xyz",
    ".gro": "chemical/x-gro",
  }),
  ...kinds("hdf5", { ".h5": "application/x-hdf5", ".hdf5": "application/x-hdf5" }),
  ...kinds("fits", {
    ".fits": "application/fits",
    ".fit": "application/fits",
    ".fts": "application/fits",
    ".fz": "application/fits",
    ".fits.gz": "application/fits",
  }),
  ...kinds("text", {
    ".txt": "text/plain",
    ".log": "text/plain",
    ".json": "application/json",
    ".yaml": "application/yaml",
    ".yml": "application/yaml",
    ".toml": "application/toml",
    ".bib": "text/x-bibtex",
    ".py": "text/x-python",
  }),
]);

export const extensionOf = (path: string): string => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  // The telescopes give their files packed whole.
  if (/.\.fits\.gz$/i.test(name)) return ".fits.gz";
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot).toLowerCase();
};

/** How much of a file is looked at to tell text from binary. */
export const SNIFF_BYTES = 8192;

/** `binary` when the start of the file is not text in any encoding the app reads (`decodeText`), `text` otherwise. */
export const sniff = (head: Uint8Array): "text" | "binary" =>
  decodeText(head.subarray(0, SNIFF_BYTES), true) === undefined ? "binary" : "text";

const HDF5_SIGNATURE = [0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a];
/** Whether an HDF5 file starts in these bytes: at 0, or after a block of the user's at 512, 1024, 2048… */
export function startsHdf5(head: Uint8Array): boolean {
  for (let at = 0; at + HDF5_SIGNATURE.length <= head.length; at = at === 0 ? 512 : at * 2)
    if (HDF5_SIGNATURE.every((byte, index) => head[at + index] === byte)) return true;
  return false;
}

const startsFits = (head: Uint8Array): boolean =>
  (head[0] === 0x1f && head[1] === 0x8b) ||
  String.fromCharCode(...head.subarray(0, 9)) === "SIMPLE  =";

/**
 * The format of a file: the extension first, then the bytes. `head` is the start of the file; a
 * text format whose head is binary, an unknown extension with a binary head, and an `.h5` or a
 * `.fits` that does not start as one, are `binary`.
 * Without a head only the extension speaks, and an unknown one is `text`.
 */
export function formatOf(path: string, head?: Uint8Array): FormatId {
  const known = BY_EXTENSION.get(extensionOf(path));
  const format: FormatId = isChartFile(path)
    ? "chart"
    : isFigureFile(path)
      ? "figure"
      : isCrateFile(path)
        ? "crate"
        : (known?.format ?? "text");
  if (head !== undefined && isTextFormat(format) && sniff(head) === "binary") return "binary";
  if (head !== undefined && format === "hdf5" && !startsHdf5(head)) return "binary";
  // The first line of a FITS file is always the same; of one that is packed only the packing shows.
  if (head !== undefined && format === "fits" && !startsFits(head)) return "binary";
  // A compiler gives its results the ending that a mesh has: those are bytes, and a mesh in OBJ is text.
  if (head !== undefined && extensionOf(path) === ".obj" && sniff(head) === "binary")
    return "binary";
  // The points of a scanner have that ending too: a molecule says first how many atoms it has.
  if (
    head !== undefined &&
    extensionOf(path) === ".xyz" &&
    !/^\s*\d+\s*\n/.test(decodeText(head.subarray(0, 200), true)?.text ?? "")
  )
    return "text";
  return format;
}

/** The media type by extension, or `undefined` when the extension is not known. */
export const mediaTypeOf = (path: string): string | undefined =>
  BY_EXTENSION.get(extensionOf(path))?.mediaType;

/** The delimiter of a delimited-text file. */
export const delimiterOf = (path: string): string => (extensionOf(path) === ".tsv" ? "\t" : ",");

/** The other formats that can open a file of this format: a text format other than `text` can be opened as text (an SVG too, by its viewer). */
export function candidatesOf(format: FormatId): FormatId[] {
  return isTextFormat(format) && format !== "text" ? ["text"] : [];
}

/** A validator of a parsed JSON document: the problems found, the first one first. */
export type JsonValidator = (value: unknown) => string[];
export type JsonValidators = Partial<Record<"ipynb" | "canvas", JsonValidator>>;

/**
 * The problems that stop `text` from being written as this format, the first first. A binary
 * format is never written as text. The notebook and canvas validators stay with their modules and
 * are passed in, so this package needs none of them.
 */
export function validateContent(
  format: FormatId,
  text: string,
  validators: JsonValidators,
): string[] {
  if (!isTextFormat(format)) return [`a ${format} file cannot be written as text`];
  if (text.includes("\0")) return ["text must not contain a NUL byte"];
  if (format !== "ipynb" && format !== "canvas" && format !== "chart" && format !== "figure")
    return [];
  const validator =
    format === "chart" ? validateChart : format === "figure" ? validateFigure : validators[format];
  if (validator === undefined) return [`no validator for ${format}`];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return ["not valid JSON"];
  }
  return validator(parsed);
}
