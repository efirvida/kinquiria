import { sniffDelimiter, type TextEncoding } from "@kinquiria/formats";
import { msg, plural } from "@lingui/core/runtime-macro";
import { i18n } from "../i18n/language.ts";
import { languageOf, nameOf } from "../languages/index.ts";
import { formatBytes } from "../ui/paths.ts";
import type { DocumentHandle, FormatId, ViewerDefinition } from "./types.ts";

const extension = (path: string): string => path.slice(path.lastIndexOf(".") + 1);

/** The separator of a table by its name, in words; once the text is there it says (a changed one keeps the extension). */
export function delimiterOf(text: string | undefined, path: string): "," | "\t" | ";" {
  const byName = path.toLowerCase().endsWith(".tsv") ? "\t" : ",";
  return text === undefined ? byName : (sniffDelimiter(text, byName) as "," | "\t" | ";");
}
export const delimiterName = (delimiter: string): string =>
  delimiter === "\t"
    ? i18n._(msg`tab`)
    : delimiter === ";"
      ? i18n._(msg`semicolon`)
      : i18n._(msg`comma`);

/** "UTF-8", "Latin 1": the encoding by the name a person knows. */
export const encodingName = (encoding: TextEncoding): string =>
  encoding === "latin1"
    ? "Latin 1"
    : encoding === "utf-8-bom"
      ? i18n._(msg`UTF-8 with its mark`)
      : "UTF-8";
const writtenIn = ({ encoding, read }: DocumentHandle): string =>
  encodingName(encoding ?? read.encoding ?? "utf-8");
/** "UTF-8, LF" */
const writing = (document: DocumentHandle): string =>
  [writtenIn(document), ...(document.text === undefined ? [] : [eolOf(document.text)])].join(", ");

/** The line ending a text uses, by its first one; LF when it has no line break. */
export const eolOf = (text: string): "LF" | "CRLF" => (/\r\n/.test(text) ? "CRLF" : "LF");

export const lineCount = (text: string): number =>
  text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

/** "19 lines, 0.9 kB" */
export const linesAndSize = (count: number, bytes: number): string => {
  const lines = i18n._(msg`${plural({ count }, { one: "# line", other: "# lines" })}`);
  return `${lines}, ${formatBytes(bytes)}`;
};
/** "48 rows, 7 columns, 2.9 kB" */
export const tableAndSize = (rows: number, columns: number, bytes: number): string =>
  `${i18n._(msg`${plural({ rows }, { one: "# row", other: "# rows" })}`)}, ${i18n._(
    msg`${plural({ columns }, { one: "# column", other: "# columns" })}`,
  )}, ${formatBytes(bytes)}`;

const textSize = ({ text, read }: DocumentHandle): string =>
  text === undefined ? formatBytes(read.bytes) : linesAndSize(lineCount(text), read.bytes);

/** A text that is not offered whole only opens for reading. */
const readOnly = (document: DocumentHandle): boolean => document.read.limit !== undefined;
export const kindOfText = (document: DocumentHandle, language: string): string =>
  readOnly(document) ? i18n._(msg`Read only · ${{ language }}`) : language;

/**
 * Every viewer of the app, in one list. A viewer is a folder here that the host loads only when a file of its format is
 * open; the host knows viewers through this list and nothing else (ADR-0060 §4). To add a viewer, add a folder and a line.
 */
export const VIEWERS: readonly ViewerDefinition[] = [
  {
    // The text viewer also opens what has a better viewer, for a person who chooses it: any of them is text on disk.
    id: "text",
    label: () => i18n._(msg`Text`),
    formats: [
      "text",
      "latex",
      "csv",
      "ipynb",
      "canvas",
      "chart",
      "figure",
      "crate",
      "image",
      "mesh",
      "molecule",
    ],
    priority: 1,
    scrolls: true,
    describe: (document) => ({
      kind: kindOfText(document, nameOf(languageOf(document.path))),
      size: textSize(document),
      text: writing(document),
    }),
    load: () => import("./text/TextViewer"),
  },
  {
    id: "markdown",
    label: () => i18n._(msg`Text`),
    formats: ["markdown"],
    priority: 10,
    scrolls: true,
    describe: (document) => ({
      kind: kindOfText(document, "Markdown"),
      size: textSize(document),
      text: writing(document),
    }),
    load: () => import("./markdown/MarkdownViewer"),
  },
  {
    id: "manuscript",
    label: () => i18n._(msg`Manuscript`),
    formats: ["latex"],
    priority: 10,
    scrolls: false,
    describe: (document) => ({
      kind: kindOfText(document, "LaTeX"),
      size: textSize(document),
      text: writing(document),
    }),
    load: () => import("./manuscript/ManuscriptViewer"),
  },
  {
    id: "csv",
    label: () => i18n._(msg`Table`),
    formats: ["csv"],
    priority: 10,
    scrolls: true,
    describe: (document) => {
      const { read, text, path } = document;
      const kind = extension(path).toUpperCase();
      if (read.format !== "csv") return { kind, size: formatBytes(read.bytes) };
      const { columns, totalRows } = read.facts;
      return {
        kind: `${totalRows} × ${columns.length} · ${kind}`,
        size: tableAndSize(totalRows, columns.length, read.bytes),
        text: [
          writtenIn(document),
          delimiterName(delimiterOf(text, path)),
          ...(text ? [eolOf(text)] : []),
        ].join(", "),
      };
    },
    load: () => import("./csv/CsvViewer"),
  },
  {
    id: "notebook-preview",
    label: () => i18n._(msg`Notebook`),
    formats: ["ipynb"],
    priority: 10,
    scrolls: true,
    workspace: "analysis",
    describe: ({ read }) => ({
      kind: i18n._(msg`Notebook, read only`),
      size:
        read.format === "ipynb"
          ? `${i18n._(msg`${plural({ cells: read.facts.cells }, { one: "# cell", other: "# cells" })}`)}, ${formatBytes(read.bytes)}`
          : formatBytes(read.bytes),
    }),
    load: () => import("./notebook-preview/NotebookPreview"),
  },
  {
    id: "map-preview",
    label: () => i18n._(msg`Map`),
    formats: ["canvas"],
    priority: 10,
    scrolls: true,
    workspace: "notes",
    describe: ({ read }) => ({
      kind: i18n._(msg`Map, read only`),
      size:
        read.format === "canvas"
          ? `${i18n._(msg`${plural({ cards: read.facts.nodes }, { one: "# card", other: "# cards" })}`)}, ${i18n._(
              msg`${plural({ links: read.facts.edges }, { one: "# link", other: "# links" })}`,
            )}`
          : formatBytes(read.bytes),
    }),
    load: () => import("./map-preview/MapPreview"),
  },
  {
    // The data behind a chart (ADR-0082).
    id: "chart-data",
    label: () => i18n._(msg`Chart data`),
    formats: ["chart"],
    priority: 10,
    scrolls: false,
    describe: ({ read }) => ({
      kind: i18n._(msg`Chart data`),
      size:
        read.format === "chart"
          ? i18n._(
              msg`${plural({ points: read.facts.points }, { one: "# point", other: "# points" })}`,
            )
          : formatBytes(read.bytes),
    }),
    load: () => import("./chart-data/ChartDataViewer"),
  },
  {
    // A figure of several panels (ADR-0088).
    id: "figure-panels",
    label: () => i18n._(msg`Figure`),
    formats: ["figure"],
    priority: 10,
    scrolls: false,
    describe: ({ read }) => ({
      kind: i18n._(msg`Figure`),
      size:
        read.format === "figure"
          ? i18n._(
              msg`${plural({ panels: read.facts.panels }, { one: "# panel", other: "# panels" })}`,
            )
          : formatBytes(read.bytes),
    }),
    load: () => import("./figure-panels/FigureViewer"),
  },
  {
    // The data package of somebody else (ADR-0106).
    id: "data-package",
    label: () => i18n._(msg`Data package`),
    formats: ["crate"],
    priority: 10,
    scrolls: true,
    describe: ({ read }) => ({
      kind: i18n._(msg`Data package`),
      size:
        read.format === "crate" && read.facts.problem === undefined
          ? i18n._(msg`${plural({ files: read.facts.files }, { one: "# file", other: "# files" })}`)
          : formatBytes(read.bytes),
    }),
    load: () => import("./data-package/DataPackageViewer"),
  },
  {
    id: "image",
    label: () => i18n._(msg`Image`),
    formats: ["image"],
    priority: 10,
    scrolls: false,
    describe: ({ read, path }) => ({
      kind: extension(path).toUpperCase(),
      size: formatBytes(read.bytes),
    }),
    load: () => import("./image/ImageViewer"),
  },
  {
    id: "pdf",
    label: () => "PDF",
    formats: ["pdf"],
    priority: 10,
    scrolls: true,
    describe: ({ read }) => ({ kind: "PDF", size: formatBytes(read.bytes) }),
  },
  {
    id: "media",
    label: ({ read }) =>
      read.mediaType?.startsWith("audio/") ? i18n._(msg`Audio`) : i18n._(msg`Video`),
    formats: ["media"],
    priority: 10,
    scrolls: false,
    describe: ({ read, path }) => ({
      kind: extension(path).toUpperCase(),
      size: formatBytes(read.bytes),
    }),
    load: () => import("./media/MediaViewer"),
  },
  {
    // A mesh, with the numbers it has on it (ADR-0060 §10): the server reads it and sends what is seen.
    id: "mesh",
    label: () => i18n._(msg`Mesh in 3D`),
    formats: ["mesh"],
    priority: 10,
    scrolls: false,
    describe: ({ read, path }) => ({
      kind: extension(path).toUpperCase(),
      size: formatBytes(read.bytes),
    }),
    load: () => import("./mesh/MeshViewer"),
  },
  {
    // A molecule, or the atoms of a crystal (ADR-0060 §10): its file is text, and the page reads it.
    id: "molecule",
    label: () => i18n._(msg`Molecule in 3D`),
    formats: ["molecule"],
    priority: 10,
    scrolls: false,
    describe: ({ read, path }) => ({
      kind: extension(path).toUpperCase(),
      size: formatBytes(read.bytes),
    }),
    load: () => import("./molecule/MoleculeViewer"),
  },
  {
    // The pictures and the tables of a FITS file (ADR-0060 §10): the server reads what is seen of it.
    id: "fits",
    label: () => i18n._(msg`Pictures and tables`),
    formats: ["fits"],
    priority: 10,
    scrolls: false,
    describe: ({ read }) => ({ kind: "FITS", size: formatBytes(read.bytes) }),
    load: () => import("./fits/FitsViewer"),
  },
  {
    // The tables of an HDF5 file (ADR-0060 §10): the server reads it where it is.
    id: "hdf5",
    label: () => i18n._(msg`Tables`),
    formats: ["hdf5"],
    priority: 10,
    scrolls: true,
    describe: ({ read }) => ({ kind: "HDF5", size: formatBytes(read.bytes) }),
    load: () => import("./hdf5/Hdf5Viewer"),
  },
  {
    id: "binary",
    label: () => i18n._(msg`No viewer`),
    formats: ["binary"],
    priority: 10,
    scrolls: false,
    describe: ({ read }) => ({ kind: i18n._(msg`Unknown kind`), size: formatBytes(read.bytes) }),
    load: () => import("./binary/BinaryViewer"),
  },
  {
    // What is known of any file, for a person who does not want its content drawn.
    id: "facts",
    label: () => i18n._(msg`Facts about the file`),
    formats: ["text", "markdown", "image", "pdf", "media", "hdf5", "mesh", "fits", "binary"],
    priority: 0,
    scrolls: false,
    describe: ({ read, path }) => ({
      kind: path.includes(".") ? extension(path).toUpperCase() : i18n._(msg`Unknown kind`),
      size: formatBytes(read.bytes),
    }),
    load: () => import("./facts/FactsViewer"),
  },
];

/** The viewers that open a format, best first: by priority, then by id, so the order never depends on the list. */
export function viewersFor(format: FormatId): readonly ViewerDefinition[] {
  return VIEWERS.filter((viewer) => viewer.formats.includes(format)).sort(
    (a, b) => b.priority - a.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** The viewer to open a format with: the preferred one when it can open it, else the best. */
export function viewerFor(format: FormatId, preferred?: string): ViewerDefinition {
  const candidates = viewersFor(format);
  const chosen = candidates.find((viewer) => viewer.id === preferred) ?? candidates[0];
  if (chosen === undefined) throw new Error(`no viewer opens ${format}`);
  return chosen;
}

/** What "Open as" offers for a file: an image is text only when it is an SVG, and a mesh when it is written as text. */
export const choicesFor = ({
  format,
  path,
  read,
}: Pick<DocumentHandle, "path" | "format"> & Partial<Pick<DocumentHandle, "read">>) =>
  viewersFor(format).filter((viewer) => {
    if (format === "image")
      return viewer.id !== (path.toLowerCase().endsWith(".svg") ? "facts" : "text");
    // It is known once the file was read, and one that is open as text is of text.
    if (format === "mesh" && viewer.id === "text")
      return read?.format === "mesh" ? read.facts.text : read?.format === "text";
    return true;
  });
