// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { formatBytes } from "../ui/paths.ts";
import type { Contributions, FormatId, ViewerDefinition } from "./types.ts";

const VIEW = [{ id: "view", label: "View" }] as const;
const none: Contributions = { meta: [], status: [], actions: [] };

const lines = (text: string): number =>
  text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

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
    contributions: ({ text }) =>
      text === undefined ? none : { ...none, meta: [`${lines(text)} lines`] },
    load: () => import("./text/TextViewer"),
  },
  {
    id: "csv",
    formats: ["csv"],
    priority: 0,
    modes: VIEW,
    scrolls: true,
    contributions: ({ read, path }) => {
      if (read.format !== "csv") return none;
      const { totalRows, columns } = read.facts;
      return {
        // The server reads a CSV or TSV only when it is UTF-8, and splits by the extension; it sends no line ending yet.
        meta: [
          `${totalRows} rows × ${columns.length} columns`,
          "UTF-8",
          path.toLowerCase().endsWith(".tsv") ? "tab" : "comma",
        ],
        status: [
          { text: `${totalRows} × ${columns.length}`, title: "Rows × columns" },
          { text: "UTF-8", title: "Encoding" },
          { text: "CSV", title: "File type" },
        ],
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
    id: "binary",
    formats: ["binary", "media"],
    priority: 0,
    modes: VIEW,
    scrolls: false,
    contributions: () => none,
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
