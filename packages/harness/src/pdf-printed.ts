/**
 * The signs and the lines that a page prints inside a box, one by one and where they stand: what the text of a table and
 * the LaTeX of an equation are read from (ADR-0004).
 *
 * They come from the drawing operations and not from the text pdf.js gives, because that joins signs of different heights
 * into one run: "N" and its small "i" would come as "Ni".
 */
import type { PrintedRule, PrintedText } from "@kinquiria/formats";
import { PDF_LIMITS } from "./pdf.js";
import { loadPdfjs } from "./pdfjs.js";

export interface PageBox {
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface Printed {
  /** The signs whose middle is in the box, in the order they are drawn. */
  readonly texts: readonly PrintedText[];
  /** The lines that lie flat in the box. */
  readonly rules: readonly PrintedRule[];
}

type Matrix = readonly [number, number, number, number, number, number];
const UNIT: Matrix = [1, 0, 0, 1, 0, 0];
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const matrixOf = (value: unknown): Matrix => {
  const list = Array.from((value ?? []) as ArrayLike<number>);
  return list.length >= 6 && list.every(Number.isFinite) ? (list as unknown as Matrix) : UNIT;
};

/** A line thicker than this, in points, is a box and not a line. */
const THICKEST = 2;
/** Fonts of tall signs: what they draw hangs from its line, instead of standing on it. */
const HANGS = /CMEX|MTEX/i;
/** More signs than this in one box is a page of text, and not a table. */
const MOST_SIGNS = 20_000;

interface Glyph {
  readonly unicode?: string;
  readonly originalCharCode?: number;
  readonly width?: number;
  readonly isSpace?: boolean;
}
interface Font {
  readonly name?: string;
  readonly fontMatrix?: readonly number[];
  readonly vertical?: boolean;
}
interface Area {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly foot: number;
}
const overlap = (a: Area, b: Area): Area => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  foot: Math.min(a.foot, b.foot),
});
/** Where a box of the file is on the page. */
function areaOf(m: Matrix, box: ArrayLike<number>): Area {
  const corners = [0, 2].flatMap((i) =>
    [1, 3].map((j) => [box[i] ?? Number.NaN, box[j] ?? Number.NaN] as const),
  );
  const xs = corners.map(([x, y]) => m[0] * x + m[2] * y + m[4]);
  const ys = corners.map(([x, y]) => m[1] * x + m[3] * y + m[5]);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    foot: Math.max(...ys),
  };
}

/** Text drawn in this mode is not seen: a scan has under its picture the words that were recognised in it. */
const UNSEEN = 3;

interface State {
  ctm: Matrix;
  /** What is outside is cut: a figure is often a whole page of which only a part is shown. */
  shown: Area;
  mode: number;
  font: Font | undefined;
  size: number;
  spacing: number;
  word: number;
  scale: number;
  rise: number;
  leading: number;
}

/** What a page prints in a box, in the reader's own system: points at scale 1, from the top left. */
export async function printedInBox(pdf: Uint8Array, box: PageBox): Promise<Printed> {
  const lib = await loadPdfjs();
  const { OPS } = lib;
  const task = lib.getDocument({
    data: new Uint8Array(pdf),
    verbosity: 0,
    useSystemFonts: false,
    disableFontFace: true,
    fontExtraProperties: true,
    stopAtErrors: false,
  });
  const timer = setTimeout(() => void task.destroy().catch(() => {}), PDF_LIMITS.timeoutMs * 6);
  try {
    const doc = await task.promise;
    if (box.page < 1 || box.page > doc.numPages) return { texts: [], rules: [] };
    const page = await doc.getPage(box.page);
    const viewport = matrixOf(page.getViewport({ scale: 1 }).transform);
    const list = await page.getOperatorList();
    const texts: PrintedText[] = [];
    const rules: PrintedRule[] = [];
    const unseen: PrintedText[] = [];
    let cutting = false;
    const inBox = (x: number, y: number) =>
      x >= state.shown.left &&
      x <= state.shown.right &&
      y >= state.shown.top &&
      y <= state.shown.foot;
    let state: State = {
      ctm: UNIT,
      shown: { left: box.x, top: box.y, right: box.x + box.width, foot: box.y + box.height },
      mode: 0,
      font: undefined,
      size: 0,
      spacing: 0,
      word: 0,
      scale: 1,
      rise: 0,
      leading: 0,
    };
    let line: Matrix = UNIT;
    let at: Matrix = UNIT;
    const stack: State[] = [];
    const move = (x: number, y: number) => {
      line = times(line, [1, 0, 0, 1, x, y]);
      at = line;
    };
    const show = (glyphs: readonly (Glyph | number)[]) => {
      const { font, size, spacing, word, scale, rise } = state;
      const unit = font?.fontMatrix?.[0] ?? 0.001;
      for (const glyph of glyphs) {
        if (typeof glyph === "number") {
          at = times(at, [1, 0, 0, 1, (-glyph / 1000) * size * scale, 0]);
          continue;
        }
        const wide = (glyph.width ?? 0) * unit * size * scale;
        const placed = times(viewport, times(state.ctm, times(at, [1, 0, 0, 1, 0, rise])));
        const text = glyph.unicode ?? "";
        const high = Math.hypot(placed[2], placed[3]) * Math.abs(size);
        const width = Math.hypot(placed[0], placed[1]) * Math.abs(wide);
        // Text that is turned (the name of an axis, a stamp at the side) is not of the line.
        const upright = Math.abs(placed[1]) < Math.abs(placed[0]) * 0.05 && placed[0] > 0;
        if (
          text !== "" &&
          upright &&
          texts.length < MOST_SIGNS &&
          inBox(
            placed[4] + width / 2,
            placed[5] + high * (HANGS.test(font?.name ?? "") ? 0.6 : -0.25),
          )
        )
          (state.mode === UNSEEN ? unseen : texts).push({
            text,
            x: placed[4],
            y: placed[5],
            width,
            size: high,
            font: font?.name,
            code: glyph.originalCharCode,
          });
        const extra = spacing + (glyph.isSpace === true ? word : 0);
        at = times(at, [1, 0, 0, 1, wide + extra * scale, 0]);
      }
    };
    list.fnArray.forEach((fn, index) => {
      const args = (list.argsArray[index] ?? []) as unknown[];
      const number = (which = 0) => Number(args[which]) || 0;
      if (fn === OPS.save) stack.push({ ...state });
      else if (fn === OPS.restore) state = stack.pop() ?? state;
      else if (fn === OPS.transform) state.ctm = times(state.ctm, matrixOf(args));
      else if (fn === OPS.paintFormXObjectBegin) {
        stack.push({ ...state });
        if (args[0]) state.ctm = times(state.ctm, matrixOf(args[0]));
        if (args[1])
          state.shown = overlap(
            state.shown,
            areaOf(times(viewport, state.ctm), args[1] as ArrayLike<number>),
          );
      } else if (fn === OPS.paintFormXObjectEnd) state = stack.pop() ?? state;
      else if (fn === OPS.beginText) {
        line = UNIT;
        at = UNIT;
      } else if (fn === OPS.setFont) {
        const name = String(args[0]);
        const held = page.commonObjs.has(name) ? page.commonObjs : page.objs;
        state.font = held.has(name) ? (held.get(name) as Font) : undefined;
        state.size = number(1);
      } else if (fn === OPS.setCharSpacing) state.spacing = number();
      else if (fn === OPS.setWordSpacing) state.word = number();
      else if (fn === OPS.setHScale) state.scale = number() / 100;
      else if (fn === OPS.setTextRise) state.rise = number();
      else if (fn === OPS.setTextRenderingMode) state.mode = number();
      else if (fn === OPS.clip || fn === OPS.eoClip) cutting = true;
      else if (fn === OPS.setLeading) state.leading = -number();
      else if (fn === OPS.setTextMatrix) {
        line = matrixOf(Array.isArray(args[0]) || ArrayBuffer.isView(args[0]) ? args[0] : args);
        at = line;
      } else if (fn === OPS.moveText) move(number(0), number(1));
      else if (fn === OPS.setLeadingMoveText) {
        state.leading = number(1);
        move(number(0), number(1));
      } else if (fn === OPS.nextLine) move(0, state.leading);
      else if (fn === OPS.showText || fn === OPS.showSpacedText)
        show((args[0] ?? []) as (Glyph | number)[]);
      else if (fn === OPS.nextLineShowText) {
        move(0, state.leading);
        show((args[0] ?? []) as (Glyph | number)[]);
      } else if (fn === OPS.constructPath) {
        const drawn = args[2] as ArrayLike<number> | null | undefined;
        const area = drawn ? areaOf(times(viewport, state.ctm), drawn) : undefined;
        if (area !== undefined && args[0] !== OPS.endPath) {
          const [wide, high] = [area.right - area.left, area.foot - area.top];
          if (high <= THICKEST && wide > THICKEST && inBox((area.left + area.right) / 2, area.top))
            rules.push({ x: area.left, y: (area.top + area.foot) / 2, width: wide });
        }
        // The path that cuts is the one drawn right after it was said.
        if (cutting && area !== undefined) state.shown = overlap(state.shown, area);
        cutting = false;
      }
    });
    page.cleanup();
    return { texts: texts.length === 0 ? unseen : texts, rules };
  } finally {
    clearTimeout(timer);
    await task.destroy().catch(() => {});
  }
}
