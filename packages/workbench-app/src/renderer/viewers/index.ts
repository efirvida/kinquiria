import { parseCsv, sniffDelimiter } from "@kinquiria/formats";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { languageOf } from "../languages/index.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { formatBytes } from "../ui/paths.ts";
import type { Contributions, DocumentHandle, FormatId, ViewerDefinition } from "./types.ts";

const VIEW = [{ id: "view", label: "View" }] as const;
/** The delimiter of a table by its name, in words; once the text is there it says (a changed delimiter keeps the extension). */
function delimiterName(text: string | undefined, path: string): string {
  const byName = path.toLowerCase().endsWith(".tsv") ? "\t" : ",";
  const delimiter = text === undefined ? byName : sniffDelimiter(text, byName);
  return delimiter === "\t" ? "tab" : delimiter === ";" ? "semicolon" : "comma";
}

/** The line ending a text mostly uses, as the head names it; "" when it has no line break. */
function eolName(text: string): string {
  const at = text.search(/[\r\n]/);
  if (at < 0) return "";
  return text[at] === "\n" ? "LF" : text[at + 1] === "\n" ? "CRLF" : "CR";
}

/** Rows and columns of the text as it is now, parsed once per text (the head asks on every render). */
let sized: { text: string; delimiter: string; rows: number; columns: number } | undefined;
function sizeOf(text: string, delimiter: string): { rows: number; columns: number } {
  if (sized?.text !== text || sized.delimiter !== delimiter) {
    const table = parseCsv(text, delimiter);
    sized = {
      text,
      delimiter,
      rows: Math.max(table.length - 1, 0),
      columns: table[0]?.length ?? 0,
    };
  }
  return sized;
}

const none: Contributions = { meta: [], status: [], actions: [] };

/** The action that hands a file to the application the system uses for it (files-media.html). */
const OPEN_IN_SYSTEM = {
  label: "Open in system application",
  icon: "external",
  feature: "Opening a file in the system application",
  system: true,
} as const;

const lines = (text: string): number =>
  text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

/** The edit limit as the person reads it (documents.ts holds the number). */
const NOT_EDITABLE = "Not editable: the file is over the 2 MB edit limit";

/** The text viewer's chrome, from the document alone: what a file it edits says about itself, and what one it only shows cannot say. */
function textContributions({ text, read, path }: DocumentHandle): Contributions {
  const size = formatBytes(read.bytes);
  const language = languageOf(path).label;
  // A notebook or a canvas is offered as JSON, not as text: this viewer shows it as the file's text and says nothing of it.
  if (text === undefined && read.limit === undefined) return none;
  if (text === undefined)
    return {
      ...none,
      meta: [size, "UTF-8"],
      save: { editable: false, reason: NOT_EDITABLE },
      status: [
        { icon: "lock", text: "Read-only", title: "Read-only: over the 2 MB edit limit" },
        { text: "UTF-8", title: "Encoding" },
        { text: language, title: "Language mode" },
      ],
    };
  const eol = text.includes("\r\n") ? "CRLF" : "LF";
  const count = lines(text);
  return {
    ...none,
    meta: [size, `${count} ${count === 1 ? "line" : "lines"}`, "UTF-8", eol],
    save: { editable: true },
    status: [
      { text: "UTF-8", title: "Encoding" },
      { text: language, title: "Language mode" },
      { text: eol, title: "End of line sequence" },
    ],
  };
}

/** The manuscript's chrome (files-manuscript.html): the main manuscript says so, then the encoding and the line ending. */
function manuscriptContributions({ text, read, path }: DocumentHandle): Contributions {
  const language = languageOf(path).label;
  if (text === undefined)
    return {
      ...none,
      meta: ["UTF-8"],
      save: { editable: false, reason: NOT_EDITABLE },
      status: [
        { icon: "lock", text: "Read-only", title: "Read-only: over the 2 MB edit limit" },
        { text: "UTF-8", title: "Encoding" },
        { text: language, title: "Language mode" },
      ],
    };
  const eol = text.includes("\r\n") ? "CRLF" : "LF";
  return {
    ...none,
    meta: [...(read.viewerFrom === "location" ? ["Main manuscript"] : []), "UTF-8", eol],
    save: { editable: true },
    status: [
      { text: "UTF-8", title: "Encoding" },
      { text: language, title: "Language mode" },
      { text: eol, title: "End of line sequence" },
    ],
  };
}

/**
 * Every viewer of the app, in one list. A viewer is a folder here that the host loads only when a file of its format is
 * open; the host knows viewers through this list and nothing else (ADR-0060 §4). To add a viewer, add a folder and a line.
 */
export const VIEWERS: readonly ViewerDefinition[] = [
  {
    id: "text",
    formats: ["text", "markdown", "latex", "ipynb", "canvas"],
    priority: 0,
    modes: VIEW,
    scrolls: true,
    contributions: textContributions,
    load: () => import("./text/TextViewer"),
  },
  {
    // The text viewer also opens `latex`, for a person who chooses it (project.yaml's `viewers`); the manuscript is the default.
    id: "manuscript",
    formats: ["latex"],
    priority: 10,
    modes: [{ id: "code", label: "Code" }],
    scrolls: false,
    contributions: manuscriptContributions,
    load: () => import("./manuscript/ManuscriptViewer"),
  },
  {
    id: "csv",
    formats: ["csv"],
    priority: 0,
    modes: VIEW,
    scrolls: true,
    contributions: ({ read, path, text }) => {
      if (read.format !== "csv") return none;
      const { totalRows, columns } = read.facts;
      const shape =
        text === undefined
          ? undefined
          : sizeOf(text, sniffDelimiter(text, path.toLowerCase().endsWith(".tsv") ? "\t" : ","));
      return {
        // The server reads a CSV or TSV only when it is UTF-8, and splits by the extension; it sends no line ending yet.
        // The size, the shape as the buffer has it now, the encoding, the delimiter and, when the text is there, its line ending.
        meta: [
          formatBytes(read.bytes),
          shape === undefined
            ? `${totalRows} rows × ${columns.length} columns`
            : `${shape.rows} rows × ${shape.columns} columns`,
          "UTF-8",
          delimiterName(text, path),
          ...(text === undefined || eolName(text) === "" ? [] : [eolName(text)]),
        ],
        status: [
          { text: `${totalRows} × ${columns.length}`, title: "Rows × columns" },
          { text: "UTF-8", title: "Encoding" },
          { text: "CSV", title: "File type" },
        ],
        // A table is edited cell by cell and saved by the host; above the edit limit the buffer is not offered, so it is only read.
        save: text === undefined ? { editable: false, reason: NOT_EDITABLE } : { editable: true },
        search: { label: "Find in table", placeholder: "Find in table" },
        actions: [
          { label: "Open in notebook", icon: "notebook", feature: "Opening a file in a notebook" },
        ],
      };
    },
    load: () => import("./csv/CsvViewer"),
  },
  {
    id: "image",
    formats: ["image"],
    priority: 0,
    modes: VIEW,
    scrolls: false,
    contributions: ({ read }) => ({
      ...none,
      meta: [read.mediaType ?? "image", formatBytes(read.bytes)],
    }),
    load: () => import("./image/ImageViewer"),
  },
  {
    id: "pdf",
    formats: ["pdf"],
    priority: 0,
    modes: VIEW,
    scrolls: false,
    contributions: ({ read }) => ({ ...none, meta: ["PDF", formatBytes(read.bytes)] }),
    load: () => import("./pdf/PdfViewer"),
  },
  {
    id: "media",
    formats: ["media"],
    priority: 0,
    modes: VIEW,
    scrolls: false,
    contributions: ({ read, path }) => ({
      meta: [read.mediaType ?? "media", formatBytes(read.bytes)],
      status: [{ text: path.split(".").pop()?.toUpperCase() ?? "Media", title: "File type" }],
      actions: [OPEN_IN_SYSTEM],
    }),
    load: () => import("./media/MediaViewer"),
  },
  {
    id: "binary",
    formats: ["binary"],
    priority: 0,
    modes: VIEW,
    scrolls: false,
    contributions: ({ read }) => ({
      meta: [read.mediaType ?? "application/octet-stream", formatBytes(read.bytes)],
      status: [{ text: "Binary", title: "File type" }],
      actions: [OPEN_IN_SYSTEM],
    }),
    load: () => import("./binary/BinaryViewer"),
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
