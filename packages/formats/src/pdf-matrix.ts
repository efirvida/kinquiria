/** Where what a page of a PDF draws is seen: its matrices, and the areas they cut. */
export type Matrix = readonly [number, number, number, number, number, number];
/** An area of a page or of its picture, with y going down. */
export interface PageArea {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export const UNIT: Matrix = [1, 0, 0, 1, 0, 0];

/** First `n`, then `m`. */
export const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** The matrix of an operation; one that is not a matrix changes nothing. */
export const matrixOf = (value: unknown): Matrix => {
  const list = Array.from((value ?? []) as ArrayLike<number>);
  return list.length >= 6 && list.every(Number.isFinite) ? (list as unknown as Matrix) : UNIT;
};

export const overlap = (a: PageArea, b: PageArea): PageArea => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
});

/** Where a box of the file, by two of its corners, is on the page. */
export function areaOf(m: Matrix, box: ArrayLike<number>): PageArea {
  const corners = [0, 2].flatMap((i) =>
    [1, 3].map((j) => [box[i] ?? Number.NaN, box[j] ?? Number.NaN] as const),
  );
  const xs = corners.map(([x, y]) => m[0] * x + m[2] * y + m[4]);
  const ys = corners.map(([x, y]) => m[1] * x + m[3] * y + m[5]);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}
