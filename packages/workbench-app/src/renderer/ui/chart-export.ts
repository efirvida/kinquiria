/*
 * A chart as a file: SVG, PNG, PDF or its data as CSV (ADR-0013 decision 9). Its caption, which says how many works it
 * counts, is always written in the file, because a chart leaves the application without the page around it.
 */

export interface ChartData {
  readonly head: readonly string[];
  readonly rows: readonly (readonly (string | number)[])[];
}

const PAD = 24;
const LINE = 16;

const escapeXml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Lines of at most `width` characters, broken between words. */
export function wrapText(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line !== "" && line.length + word.length + 1 > width) {
      lines.push(line);
      line = word;
    } else line = line === "" ? word : `${line} ${word}`;
  }
  return line === "" ? lines : [...lines, line];
}

/** The rows of a chart as CSV, under its caption. */
export function csvOf(caption: string, { head, rows }: ChartData): string {
  const cell = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
  return `${[`# ${caption.replace(/\s+/g, " ")}`, ...[head, ...rows].map((row) => row.map(cell).join(","))].join("\n")}\n`;
}

/** What of its look a drawing keeps when it leaves the page: the styles come from the application's own sheets. */
const KEPT = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "text-anchor",
] as const;

/** A mixed colour as `rgb()`: `color(srgb …)`, which a browser gives for one, is not read by other programs. */
export const plainColour = (value: string): string =>
  value.replace(
    /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ [\d.]+)?\)/g,
    (_, ...parts: string[]) =>
      `rgb(${parts
        .slice(0, 3)
        .map((part) => Math.round(Math.min(1, Math.max(0, Number(part))) * 255))
        .join(", ")})`,
  );

function inlined(svg: SVGSVGElement): string {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const from = [svg, ...svg.querySelectorAll<SVGElement>("*")];
  const to = [copy, ...copy.querySelectorAll<SVGElement>("*")];
  from.forEach((element, index) => {
    const target = to[index];
    if (target === undefined) return;
    const style = getComputedStyle(element);
    target.setAttribute(
      "style",
      KEPT.map((name) => `${name}:${plainColour(style.getPropertyValue(name))}`).join(";"),
    );
    for (const name of [...target.getAttributeNames()])
      // What the style says already is not said twice: an attribute may name a colour that only the page knows.
      if (/^(aria-|data-|class$|role$|tabindex$|id$)/.test(name) || KEPT.includes(name as never))
        target.removeAttribute(name);
  });
  return copy.innerHTML;
}

/** The colours of the page, for the parts of the file the page does not draw. */
function colours() {
  const style = getComputedStyle(document.documentElement);
  const of = (name: string) => style.getPropertyValue(name).trim();
  return {
    paper: of("--surface"),
    ink: of("--ink"),
    muted: of("--ink-muted"),
    bar: of("--series-1"),
    font: getComputedStyle(document.body).fontFamily.replace(/"/g, "'"),
  };
}

/** The bars of a ranking, which the page draws as a list. */
function bars({ rows }: ChartData, width: number) {
  const { ink, bar } = colours();
  const most = Math.max(1, ...rows.map((row) => Number(row.at(-1)) || 0));
  const label = Math.round(width * 0.42);
  const body = rows
    .map((row, index) => {
      const y = index * 24;
      const count = Number(row.at(-1)) || 0;
      const name = String(row[0]);
      const shown = name.length > 44 ? `${name.slice(0, 43)}…` : name;
      return `<text x="0" y="${y + 13}" font-size="12" fill="${ink}">${escapeXml(shown)}</text><rect x="${label}" y="${y + 3}" width="${Math.max(1, ((width - label - 48) * count) / most)}" height="12" fill="${bar}"/><text x="${width}" y="${y + 13}" font-size="12" text-anchor="end" fill="${ink}">${escapeXml(String(row.at(-1)))}</text>`;
    })
    .join("");
  return { body, height: rows.length * 24 };
}

/** About how wide a word of the key is, at its size. */
const KEY_LETTER = 6.6;

/**
 * The key of a chart, which the page writes beside the drawing: each part is a mark with its name, a name, or a scale of
 * colour between two values. It is drawn again, because the picture leaves without the page.
 */
function keyOf(key: Element, width: number): { body: string; height: number } {
  const { ink } = colours();
  let x = 0;
  let y = 0;
  const parts = [...key.children].map((part) => {
    const mark = part.querySelector<SVGElement>("svg > *");
    const scale = part.querySelector<HTMLElement>(".ch-ramp");
    const text = (at: number, words: string) =>
      `<text x="${at}" y="${y + 11}" font-size="12" fill="${ink}">${escapeXml(words)}</text>`;
    const words = [...part.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? "");
    const long = words.join("").length * KEY_LETTER + (mark ? 18 : 0) + (scale ? 112 : 0);
    if (x > 0 && x + long > width) {
      x = 0;
      y += 18;
    }
    const at = x;
    x += long + 16;
    if (mark)
      return `<path transform="translate(${at} ${y})" d="${mark.getAttribute("d") ?? ""}" fill="${plainColour(getComputedStyle(mark).fill)}"/>${text(at + 18, words.join(""))}`;
    if (!scale) return text(at, words.join(""));
    const [low = "", high = ""] = words;
    const [from = ink, to = ink] =
      plainColour(getComputedStyle(scale).backgroundImage).match(/rgba?\([^)]*\)/g) ?? [];
    const start = at + low.length * KEY_LETTER + 8;
    return `${text(at, low)}<linearGradient id="scale"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient><rect x="${start}" y="${y + 1}" width="96" height="10" fill="url(#scale)"/>${text(start + 104, high)}`;
  });
  return { body: parts.join(""), height: parts.length === 0 ? 0 : y + 26 };
}

export interface Picture {
  readonly svg: string;
  readonly width: number;
  readonly height: number;
}

/** The drawing with its title above and its caption under it, as one SVG that needs nothing of the page. */
export function pictureOf(
  title: string,
  caption: string,
  data: ChartData,
  drawing: SVGSVGElement | null,
  key: Element | null = null,
): Picture {
  const { paper, ink, muted, font } = colours();
  const box = drawing?.viewBox.baseVal;
  const width = box?.width ?? 640;
  const inner = drawing === null || box === undefined ? bars(data, width) : undefined;
  const height = inner?.height ?? box?.height ?? 0;
  const lines = wrapText(caption, Math.floor(width / 6.2));
  const names = key === null ? { body: "", height: 0 } : keyOf(key, width);
  const top = PAD + 28 + names.height;
  const full = {
    width: width + 2 * PAD,
    height: Math.ceil(top + height + 12 + lines.length * LINE + PAD),
  };
  const body = inner?.body ?? (drawing === null ? "" : inlined(drawing));
  const note = lines
    .map(
      (line, index) =>
        `<text x="${PAD}" y="${top + height + 24 + index * LINE}" font-size="11" fill="${muted}">${escapeXml(line)}</text>`,
    )
    .join("");
  return {
    ...full,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full.width} ${full.height}" width="${full.width}" height="${full.height}" font-family="${font}"><rect width="100%" height="100%" fill="${paper}"/><text x="${PAD}" y="${PAD + 12}" font-size="15" font-weight="600" fill="${ink}">${escapeXml(title)}</text><g transform="translate(${PAD} ${PAD + 28})">${names.body}</g><g transform="translate(${PAD} ${top})">${body}</g>${note}</svg>`,
  };
}

/** Twice the size of the drawing, so a printed page is not blurred. */
const SCALE = 2;

async function canvasOf({ svg, width, height }: Picture): Promise<HTMLCanvasElement> {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width * SCALE;
  canvas.height = height * SCALE;
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const blobOf = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob === null ? reject(new Error("no picture")) : resolve(blob)),
      type,
      0.95,
    ),
  );

/** One page that holds one JPEG, the size of the picture in points. */
export function pdfOf(
  jpeg: Uint8Array,
  size: { readonly width: number; readonly height: number },
  pixels: { readonly width: number; readonly height: number },
): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder();
  const draw = `q ${size.width} 0 0 ${size.height} 0 0 cm /Im Do Q`;
  const objects: Uint8Array[][] = [
    [text.encode("<< /Type /Catalog /Pages 2 0 R >>")],
    [text.encode("<< /Type /Pages /Kids [3 0 R] /Count 1 >>")],
    [
      text.encode(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size.width} ${size.height}] /Contents 4 0 R /Resources << /XObject << /Im 5 0 R >> >> >>`,
      ),
    ],
    [text.encode(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)],
    [
      text.encode(
        `<< /Type /XObject /Subtype /Image /Width ${pixels.width} /Height ${pixels.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
      ),
      jpeg,
      text.encode("\nendstream"),
    ],
  ];
  const parts: Uint8Array[] = [text.encode("%PDF-1.4\n")];
  const length = () => parts.reduce((sum, part) => sum + part.length, 0);
  const offsets = objects.map((object, index) => {
    const at = length();
    parts.push(text.encode(`${index + 1} 0 obj\n`), ...object, text.encode("\nendobj\n"));
    return at;
  });
  const xref = length();
  parts.push(
    text.encode(
      `xref\n0 6\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
    ),
  );
  const file = new Uint8Array(length());
  let at = 0;
  for (const part of parts) {
    file.set(part, at);
    at += part.length;
  }
  return file;
}

export type PictureKind = "svg" | "png" | "pdf";

export async function pictureFile(picture: Picture, kind: PictureKind): Promise<Blob> {
  if (kind === "svg") return new Blob([picture.svg], { type: "image/svg+xml" });
  const canvas = await canvasOf(picture);
  if (kind === "png") return blobOf(canvas, "image/png");
  const jpeg = new Uint8Array(await (await blobOf(canvas, "image/jpeg")).arrayBuffer());
  return new Blob([pdfOf(jpeg, picture, canvas)], { type: "application/pdf" });
}

/** A file name from the words of a chart: "Publications per year" gives `publications-per-year`. */
export const fileStem = (title: string): string =>
  title
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");

/** The browser keeps the file where the person's downloads go; no path of the server is written to. */
export function saveFile(name: string, content: Blob | string, type = "text/plain"): void {
  const blob = typeof content === "string" ? new Blob([content], { type }) : content;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
