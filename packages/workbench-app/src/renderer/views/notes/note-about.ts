/** What a new note can be about, besides nothing in particular: a file of the project or some of its lines, or a web page. */
export type NoteAbout =
  | { readonly kind: "file"; readonly path: string; readonly from?: number; readonly to?: number }
  | { readonly kind: "link"; readonly url: string };

/** "data/coupons.csv, rows 12 to 27": the file, and which of its lines or rows, as a person writes it in either language. */
const PART = /,\s*(?:rows?|lines?|filas?|l[ií]neas?)\s+(\d+)(?:\s*(?:to|a|[-–])\s*(\d+))?\s*$/i;

/** What the person typed under "About", or nothing when it is empty. */
export function aboutFrom(kind: "file" | "link", typed: string): NoteAbout | undefined {
  const text = typed.trim();
  if (text === "") return undefined;
  if (kind === "link") return { kind, url: text };
  const part = PART.exec(text);
  if (part === null) return { kind, path: text };
  const from = Number(part[1]);
  const to = part[2] === undefined ? from : Number(part[2]);
  return { kind, path: text.slice(0, part.index).trim(), from, to };
}
