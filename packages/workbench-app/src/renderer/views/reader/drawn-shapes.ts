import {
  areaOf,
  type DrawnShape,
  type Matrix,
  matrixOf,
  overlap,
  type PageArea,
  times,
} from "@kinquiria/formats";

type Colour = readonly [number, number, number];
type Place = readonly [number, number];
export interface Operations {
  readonly fnArray: readonly number[];
  readonly argsArray: readonly unknown[];
}

/** The pieces of a path as pdf.js keeps them (its `DrawOPS`), and how many numbers each has. */
const [MOVE, LINE, CURVE, QUADRATIC, CLOSE] = [0, 1, 2, 3, 4];
/** More paths than this is a map or a mesh, and not a chart. */
const MOST_PATHS = 20_000;
/** A path smaller than this part of the box is one mark, also when it has two strokes: a cross. */
const MARK = 0.04;

function colourOf(value: unknown): Colour | undefined {
  const hex =
    typeof value === "string" ? /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value) : null;
  return hex === null
    ? undefined
    : ([1, 2, 3].map((i) => Number.parseInt(hex[i] ?? "0", 16)) as unknown as Colour);
}

/** The corners of a path, a list for each time the pen was lifted. The middle points of a curve are not on it. */
function partsOf(data: ArrayLike<number>, matrix: Matrix) {
  const parts: { points: Place[]; closed: boolean }[] = [];
  const put = (i: number): Place => {
    const [x, y] = [data[i] ?? 0, data[i + 1] ?? 0];
    return [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]];
  };
  for (let i = 0; i < data.length; ) {
    const what = data[i++];
    const last = parts.at(-1);
    if (what === MOVE) {
      parts.push({ points: [put(i)], closed: false });
      i += 2;
    } else if (what === LINE) {
      last?.points.push(put(i));
      i += 2;
    } else if (what === CURVE) {
      last?.points.push(put(i + 4));
      i += 6;
    } else if (what === QUADRATIC) {
      last?.points.push(put(i + 2));
      i += 4;
    } else if (what === CLOSE) {
      if (last !== undefined) last.closed = true;
    } else break;
  }
  return parts;
}

/**
 * The paths that a page draws in a box, by their corners on the picture of the box (ADR-0082 decision 5). `view` takes a place of the
 * file to the picture, and `size` is that of the picture.
 */
export function drawnShapes(
  list: Operations,
  ops: Readonly<Record<string, number>>,
  view: Matrix,
  size: { readonly width: number; readonly height: number },
): DrawnShape[] {
  interface State {
    ctm: Matrix;
    /** What is outside is cut: a figure can have a layer that is never seen. */
    shown: PageArea;
    stroke: Colour | undefined;
    fill: Colour | undefined;
    dash: string;
  }
  const black: Colour = [0, 0, 0];
  let state: State = {
    ctm: view,
    shown: { left: 0, top: 0, right: size.width, bottom: size.height },
    stroke: black,
    fill: black,
    dash: "",
  };
  const stack: State[] = [];
  let cutting = false;
  const shapes: DrawnShape[] = [];
  const strokes = new Set(
    [
      "stroke",
      "closeStroke",
      "fillStroke",
      "eoFillStroke",
      "closeFillStroke",
      "closeEOFillStroke",
    ].map((name) => ops[name]),
  );
  const fills = new Set(
    ["fill", "eoFill", "fillStroke", "eoFillStroke", "closeFillStroke", "closeEOFillStroke"].map(
      (name) => ops[name],
    ),
  );
  const closes = new Set(
    ["closeStroke", "closeFillStroke", "closeEOFillStroke"].map((n) => ops[n]),
  );
  for (const [index, fn] of list.fnArray.entries()) {
    const args = (list.argsArray[index] ?? []) as unknown[];
    if (fn === ops.save) stack.push({ ...state });
    else if (fn === ops.restore || fn === ops.paintFormXObjectEnd) state = stack.pop() ?? state;
    else if (fn === ops.transform) {
      state.ctm = times(state.ctm, matrixOf(args));
    } else if (fn === ops.paintFormXObjectBegin) {
      stack.push({ ...state });
      state.ctm = times(state.ctm, matrixOf(args[0]));
      if (args[1])
        state.shown = overlap(state.shown, areaOf(state.ctm, args[1] as ArrayLike<number>));
    } else if (fn === ops.clip || fn === ops.eoClip) cutting = true;
    else if (fn === ops.setDash)
      state.dash = Array.from((args[0] ?? []) as ArrayLike<number>, (part) => part.toFixed(1)).join(
        " ",
      );
    else if (fn === ops.setStrokeRGBColor) state.stroke = colourOf(args[0]);
    else if (fn === ops.setFillRGBColor) state.fill = colourOf(args[0]);
    else if (fn === ops.setStrokeColorN || fn === ops.setStrokeTransparent)
      state.stroke = undefined;
    else if (fn === ops.setFillColorN || fn === ops.setFillTransparent) state.fill = undefined;
    else if (fn === ops.constructPath) {
      const how = args[0] as number;
      const { shown } = state;
      // The path that cuts is the one drawn right after it was said.
      if (cutting && args[2])
        state.shown = overlap(shown, areaOf(state.ctm, args[2] as ArrayLike<number>));
      cutting = false;
      const [data] = (args[1] ?? []) as [unknown];
      const stroke = strokes.has(how) ? state.stroke : undefined;
      const fill = fills.has(how) ? state.fill : undefined;
      if (!ArrayBuffer.isView(data) && !Array.isArray(data)) continue;
      if (stroke === undefined && fill === undefined) continue;
      if (shapes.length >= MOST_PATHS) return [];
      const parts = partsOf(data as ArrayLike<number>, state.ctm);
      const all = parts.flatMap(({ points }) => points);
      const bounds = (axis: 0 | 1) => {
        let [least, most] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
        for (const place of all) {
          least = Math.min(least, place[axis]);
          most = Math.max(most, place[axis]);
        }
        return [least, most] as const;
      };
      const [[left, right], [top, bottom]] = [bounds(0), bounds(1)];
      if (right < shown.left || bottom < shown.top || left > shown.right || top > shown.bottom)
        continue;
      const largest = Math.max(size.width, size.height) * MARK;
      const seen = {
        ...(stroke === undefined ? {} : { stroke }),
        ...(fill === undefined ? {} : { fill }),
        ...(stroke === undefined || state.dash === "" ? {} : { dash: state.dash }),
      };
      const isClosed = (closed: boolean) => closed || fill !== undefined || closes.has(how);
      if (right - left < largest && bottom - top < largest)
        shapes.push({ points: all, closed: isClosed(parts.every((one) => one.closed)), ...seen });
      else
        for (const { points, closed } of parts)
          shapes.push({ points, closed: isClosed(closed), ...seen });
    }
  }
  return shapes;
}
