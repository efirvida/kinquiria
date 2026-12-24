// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { type Box, boundsOf, curveOf, fanOut, type Point } from "./graph-layout.ts";

export interface PictureColours {
  readonly ink: string;
  readonly muted: string;
  readonly surface: string;
  readonly edge: string;
  readonly primary: string;
  readonly series: readonly string[];
  readonly font: string;
}

/** The colours of a picture as the page has them now, light or dark. */
export function pageColours(): PictureColours {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => style.getPropertyValue(name).trim();
  return {
    ink: read("--ink"),
    muted: read("--ink-muted"),
    surface: read("--surface"),
    edge: read("--ink-faint"),
    primary: read("--primary"),
    series: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => read(`--series-${i}`)),
    font: read("--font-sans").replace(/"/g, ""),
  };
}

export interface PictureGraph {
  readonly nodes: readonly {
    readonly id: string;
    readonly label: string;
    readonly size: number;
    readonly font: number;
    readonly group?: number | undefined;
    /** Drawn as a rounded square in the main colour, its name in bold (a theme of the vocabulary map). */
    readonly square?: boolean;
    /** Drawn as a card of this size: its title, and this line under it. */
    readonly card?: { readonly width: number; readonly height: number; readonly under: string };
  }[];
  readonly lines: readonly {
    readonly key: string;
    readonly a: string;
    readonly b: string;
    readonly width: number;
    readonly dash?: readonly number[] | undefined;
    /** In the main colour. */
    readonly strong?: boolean;
  }[];
  readonly positions: ReadonlyMap<string, Point>;
  /** How much a line alone between two nodes bends. */
  readonly bend: number;
  /** The frames of the groups, each with its name. */
  readonly frames?: readonly {
    readonly box: Box;
    readonly label: string;
    readonly group: number;
  }[];
}

const esc = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch] ?? ch,
  );

/**
 * A graph as an SVG file with its title, its caption and its denominators, written from the model's positions: it needs
 * nothing of the page but its colours.
 */
export function graphPicture(
  { nodes, lines, positions, bend, frames = [] }: PictureGraph,
  caption: { readonly title: string; readonly lines: readonly string[] },
  colours: PictureColours,
): string {
  const corners = frames.flatMap(({ box }) => [
    { x: box.x1, y: box.y1 },
    { x: box.x2, y: box.y2 },
  ]);
  const box = boundsOf([...positions.values(), ...corners], 60);
  const w = Math.max(box.x2 - box.x1, 420);
  const h = box.y2 - box.y1;
  const head = 28 + caption.lines.length * 16 + 12;
  const num = (value: number) => value.toFixed(1);
  const series = (group: number | undefined) =>
    group === undefined
      ? colours.muted
      : (colours.series[group % colours.series.length] ?? colours.muted);
  const bends = fanOut(lines, bend);
  const body = [
    ...frames.map(
      ({ box: { x1, y1, x2, y2 }, label, group }) =>
        `<rect x="${num(x1)}" y="${num(y1)}" width="${num(x2 - x1)}" height="${num(y2 - y1)}" rx="10" fill="${series(group)}" fill-opacity=".08" stroke="${series(group)}" stroke-opacity=".35"/><text x="${num((x1 + x2) / 2)}" y="${num(y1 - 6)}" text-anchor="middle" font-size="13" fill="${colours.muted}">${esc(label)}</text>`,
    ),
    ...lines.map((line) => {
      const a = positions.get(line.a);
      const b = positions.get(line.b);
      if (!a || !b) return "";
      const d = curveOf(a, b, line.a, line.b, bends.get(line.key)).d.replace(
        /-?\d+(\.\d+)?/g,
        (match: string) => num(Number(match)),
      );
      return `<path d="${d}" fill="none" stroke="${line.strong ? colours.primary : colours.edge}" stroke-opacity="${line.strong ? ".6" : ".5"}" stroke-width="${line.width}"${line.dash === undefined ? "" : ` stroke-dasharray="${line.dash.join(" ")}" stroke-linecap="round"`}/>`;
    }),
    ...nodes.map((node) => {
      const p = positions.get(node.id);
      if (!p) return "";
      const half = node.size / 2;
      if (node.card !== undefined) {
        const { width, height, under } = node.card;
        const x = p.x - width / 2;
        const y = p.y - height / 2;
        const title = node.label.length > 30 ? `${node.label.slice(0, 29)}…` : node.label;
        return `<rect x="${num(x)}" y="${num(y)}" width="${width}" height="${height}" rx="9" fill="${colours.surface}" stroke="${colours.edge}"/><rect x="${num(x)}" y="${num(y)}" width="6" height="${height}" rx="3" fill="${series(node.group)}"/><text x="${num(x + 16)}" y="${num(y + 24)}" font-size="12.5" font-weight="600" fill="${colours.ink}">${esc(title)}</text><text x="${num(x + 16)}" y="${num(y + 40)}" font-size="10.5" fill="${colours.muted}">${esc(under)}</text>`;
      }
      if (node.square)
        return `<rect x="${num(p.x - half)}" y="${num(p.y - half)}" width="${node.size}" height="${node.size}" rx="${node.size / 4}" fill="${colours.primary}" stroke="${colours.surface}"/><text x="${num(p.x + half + 7)}" y="${num(p.y + 4)}" font-size="${node.font}" font-weight="700" fill="${colours.ink}">${esc(node.label)}</text>`;
      return `<circle cx="${num(p.x)}" cy="${num(p.y)}" r="${half}" fill="${series(node.group)}" stroke="${colours.surface}"/><text x="${num(p.x + half + 4)}" y="${num(p.y + 3)}" font-size="${node.font}" fill="${colours.ink}">${esc(node.label)}</text>`;
    }),
  ].join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(w)}" height="${Math.ceil(h + head)}" viewBox="0 0 ${Math.ceil(w)} ${Math.ceil(h + head)}" font-family="${esc(colours.font)}"><rect width="100%" height="100%" fill="${colours.surface}"/><text x="14" y="22" font-size="14" font-weight="600" fill="${colours.ink}">${esc(caption.title)}</text>${caption.lines.map((line, i) => `<text x="14" y="${40 + i * 16}" font-size="11" fill="${colours.muted}">${esc(line)}</text>`).join("")}<g transform="translate(${num(-box.x1)} ${num(head - box.y1)})">${body}</g></svg>`;
}
