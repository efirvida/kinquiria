import { latexSource } from "../../ui/math-tree";
import { settleText } from "./outputflow";
import { tableOf } from "./table";
import type { NbOutput } from "./types";

const joined = (value: unknown): string | undefined =>
  typeof value === "string" ? value : Array.isArray(value) ? value.join("") : undefined;
const dataOf = (output: NbOutput): Readonly<Record<string, unknown>> | undefined =>
  output.output_type === "display_data" || output.output_type === "execute_result"
    ? (output.data as Readonly<Record<string, unknown>>)
    : undefined;

/** Whether an output is a picture. */
export const isImage = (output: NbOutput | undefined): boolean => {
  const data = output === undefined ? undefined : dataOf(output);
  return data?.["image/png"] !== undefined || data?.["image/svg+xml"] !== undefined;
};

/** An output as text for another program: a table with tabs between its cells, else the text it holds. */
export function outputData(output: NbOutput): string {
  if (output.output_type === "stream") return settleText(joined(output.text) ?? "");
  if (output.output_type === "error") return `${output.ename}: ${output.evalue}`;
  const data = dataOf(output) ?? {};
  const table = tableOf(joined(data["text/html"]) ?? "");
  if (table !== undefined)
    return [
      table.head.join("\t"),
      ...table.rows.map((row) =>
        [...(row.header === undefined ? [] : [row.header]), ...row.cells].join("\t"),
      ),
    ].join("\n");
  const latex = joined(data["text/latex"]);
  return (
    joined(data["text/markdown"]) ??
    (latex === undefined ? undefined : latexSource(latex).src) ??
    joined(data["image/svg+xml"]) ??
    joined(data["text/plain"]) ??
    ""
  );
}

/** Puts an output's picture in the clipboard as PNG, the one kind every program takes; an SVG is drawn first. */
export async function copyImage(output: NbOutput): Promise<void> {
  const data = dataOf(output) ?? {};
  const png = joined(data["image/png"])?.replace(/\s+/g, "");
  const svg = joined(data["image/svg+xml"]);
  const image = new Image();
  image.src =
    png === undefined
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg ?? "")}`
      : `data:image/png;base64,${png}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext("2d")?.drawImage(image, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (blob !== null) await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}
