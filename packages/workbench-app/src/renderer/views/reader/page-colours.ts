/**
 * PDF pages in a dark theme (ADR-0071 decisions 9 to 14): the paper and the text take the theme's colours, and a figure
 * keeps its own on a white card. The technique is the one measured in experiments/pdf-dark (candidate "Bw"): pdf.js paints
 * through a wrapper of the canvas context that changes the fill and stroke colours set outside a form XObject.
 */
import type { PageViewport, PDFPageProxy } from "pdfjs-dist";

export interface PageColours {
  readonly ink: string;
  readonly paper: string;
}

type Rgb = readonly [number, number, number];
/** A plain colour, as the theme writes its own. */
export const HEX = /^#[0-9a-f]{6}$/i;
const rgbOf = (hex: string): Rgb => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];
const hexOf = (rgb: readonly number[]): string =>
  `#${rgb
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
const linear = (channel: number): number => {
  const v = channel / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgb): number =>
  0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

function toHsl([red, green, blue]: Rgb): [number, number, number] {
  const [r, g, b] = [red / 255, green / 255, blue / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const span = max - min;
  if (span === 0) return [0, 0, light];
  const hue =
    max === r ? ((g - b) / span) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return [(hue * 60 + 360) % 360, span / (1 - Math.abs(2 * light - 1)), light];
}
function fromHsl(hue: number, saturation: number, light: number): number[] {
  const c = (1 - Math.abs(2 * light - 1)) * saturation;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  const turns: readonly Rgb[] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ];
  return (turns[Math.floor(hue / 60) % 6] ?? [0, 0, 0]).map((v) => (v + m) * 255);
}

/**
 * The colour a page paints with, for the one its file asks for: a grey goes between the theme's text and paper by its
 * luminance; a coloured value keeps its hue and has its lightness turned over, so red text stays red and can be read.
 * What is not a plain colour (a pattern) is left as it is.
 */
export function pageColour({ ink, paper }: PageColours): (asked: unknown) => unknown {
  const text = rgbOf(ink);
  const ground = rgbOf(paper);
  return (asked) => {
    if (typeof asked !== "string" || !HEX.test(asked)) return asked;
    const rgb = rgbOf(asked);
    const [hue, saturation, light] = toHsl(rgb);
    if (saturation < 0.08) {
      const t = Math.sqrt(luminance(rgb));
      return hexOf(text.map((v, i) => v + ((ground[i] ?? 0) - v) * t));
    }
    const turned = 1 - 0.75 * light;
    return hexOf(fromHsl(hue, saturation * Math.min(1, turned / 0.5), turned));
  };
}

type Ops = Record<string, number>;
interface OperatorList {
  readonly fnArray: readonly number[];
  readonly argsArray: readonly (readonly unknown[] | null)[];
}

/** Starts drawing the page on the canvas; in `colours`, or in the document's own when they are absent. */
export function drawPage(
  page: PDFPageProxy,
  ops: Ops,
  {
    canvas,
    viewport,
    ratio,
    colours,
  }: {
    canvas: HTMLCanvasElement;
    viewport: PageViewport;
    ratio: number;
    colours: PageColours | undefined;
  },
): { readonly promise: Promise<void>; cancel(): void } {
  const plain = {
    canvas,
    viewport,
    ...(ratio === 1 ? {} : { transform: [ratio, 0, 0, ratio, 0, 0] }),
  };
  const real = colours === undefined ? null : canvas.getContext("2d", { alpha: false });
  if (colours === undefined || real === null) return page.render(plain);

  const change = pageColour(colours);
  /** How deep in form XObjects the operation about to run is: what is inside one is a figure and keeps its colours. */
  let depth = 0;
  let entered = false;
  let last = -1;
  let awaitsBox = false;
  /** The colours the file asked for, to give them back inside a figure. */
  let asked: { fill: unknown; stroke: unknown } = { fill: "#000000", stroke: "#000000" };
  const saved: (typeof asked)[] = [];
  const methods = new Map<string | symbol, unknown>();
  const context = new Proxy(real, {
    get(target, key) {
      if (key === "save")
        return () => {
          saved.push(asked);
          target.save();
          if (!entered) return;
          entered = false;
          target.fillStyle = asked.fill as string;
          target.strokeStyle = asked.stroke as string;
        };
      if (key === "restore")
        return () => {
          asked = saved.pop() ?? asked;
          target.restore();
        };
      const value = Reflect.get(target, key, target);
      if (typeof value !== "function") return value;
      // pdf.js calls these for every letter of the page: each is bound once.
      let bound = methods.get(key);
      if (bound === undefined) {
        bound = value.bind(target);
        methods.set(key, bound);
      }
      return bound;
    },
    set(target, key, value) {
      const painted =
        depth === 0 && (key === "fillStyle" || key === "strokeStyle") ? change(value) : value;
      if (key === "fillStyle") asked = { ...asked, fill: value };
      if (key === "strokeStyle") asked = { ...asked, stroke: value };
      return Reflect.set(target, key, painted, target);
    },
  });
  // pdf.js asks the canvas for its context once, when the drawing starts.
  canvas.getContext = (() => context) as unknown as typeof canvas.getContext;
  const release = () => {
    if (Object.hasOwn(canvas, "getContext")) delete (canvas as { getContext?: unknown }).getContext;
  };
  const task = page.render({
    ...plain,
    // The page is filled through the same context: white goes in and the theme's paper comes out.
    background: "#ffffff",
    // Called in order before each operation, and again for one that waited for an object.
    operationsFilter: (index: number, list: OperatorList) => {
      if (index === last) return true;
      last = index;
      const operation = list.fnArray[index];
      if (operation === ops.paintFormXObjectBegin) {
        depth += 1;
        entered = depth === 1;
        awaitsBox ||= depth === 1;
      } else if (operation === ops.paintFormXObjectEnd) depth -= 1;
      else if (awaitsBox && operation === ops.constructPath) {
        const args = list.argsArray[index];
        const box = args?.[2] as ArrayLike<number> | undefined;
        if (args?.[0] === ops.endPath && box !== undefined && box !== null) {
          // The figure's box, which pdf.js turns into a clip right after the figure begins: its white card.
          awaitsBox = false;
          const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = Array.from(box);
          real.save();
          real.fillStyle = "#ffffff";
          real.fillRect(x0, y0, x1 - x0, y1 - y0);
          real.restore();
        }
      }
      return true;
    },
  } as Parameters<PDFPageProxy["render"]>[0]);
  return { promise: task.promise.finally(release), cancel: () => task.cancel() };
}
