/** Where a mesh is looked at from: how it is turned, how near it is, and how far to a side. */

export type Vector = readonly [number, number, number];
/** How it is turned, as a quaternion: x, y, z, w. */
type Turn = readonly [number, number, number, number];
export interface Camera {
  readonly turn: Turn;
  /** 1 is the whole mesh in the window. */
  readonly near: number;
  readonly aside: readonly [number, number];
}

const times = ([ax, ay, az, aw]: Turn, [bx, by, bz, bw]: Turn): Turn => [
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
  aw * bw - ax * bx - ay * by - az * bz,
];
const around = ([x, y, z]: Vector, angle: number): Turn => {
  const s = Math.sin(angle / 2);
  return [x * s, y * s, z * s, Math.cos(angle / 2)];
};
const unit = ([x, y, z, w]: Turn): Turn => {
  const size = Math.hypot(x, y, z, w);
  return [x / size, y / size, z / size, w / size];
};

const UPRIGHT = around([1, 0, 0], -Math.PI / 2);
/** Along an axis, with z up; along z, with y up. */
export const along = (axis: 0 | 1 | 2): Turn =>
  axis === 2
    ? [0, 0, 0, 1]
    : axis === 1
      ? UPRIGHT
      : times(UPRIGHT, around([0, 0, 1], -Math.PI / 2));
/** From a corner, from above; a flat mesh is looked at from its front. */
export function first(size: Vector): Camera {
  const flat = size.findIndex((one) => one <= Math.max(...size) * 1e-6);
  const turn =
    flat >= 0 && Math.max(...size) > 0
      ? along(flat as 0 | 1 | 2)
      : times(around([1, 0, 0], 0.5), times(UPRIGHT, around([0, 0, 1], -0.6)));
  return { turn: unit(turn), near: 1, aside: [0, 0] };
}

/** Turned by the pointer or the arrows: to a side and up, in radians, as it is seen. */
export const turned = (camera: Camera, side: number, up: number): Camera => ({
  ...camera,
  turn: unit(times(times(around([0, 1, 0], side), around([1, 0, 0], up)), camera.turn)),
});
const MOST_NEAR = 200;
export const nearer = (camera: Camera, by: number): Camera => {
  const near = Math.min(MOST_NEAR, Math.max(0.1, camera.near * by));
  const grown = near / camera.near;
  return { ...camera, near, aside: [camera.aside[0] * grown, camera.aside[1] * grown] };
};
/** Moved to a side and up, in halves of the least side of the window. */
export const moved = (camera: Camera, side: number, up: number): Camera => ({
  ...camera,
  aside: [camera.aside[0] + side, camera.aside[1] + up],
});

/** The three columns of the turn: where each axis of the mesh goes on the screen (right, up, to the person). */
export function axesOf({ turn: [x, y, z, w] }: Camera): readonly [Vector, Vector, Vector] {
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
    [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
    [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
  ];
}

/** The places of the mesh to those of the window: with no perspective, so that lengths can be compared. By columns. */
export function matrixOf(
  camera: Camera,
  radius: number,
  width: number,
  height: number,
): Float32Array {
  const [x, y, z] = axesOf(camera);
  const least = Math.min(width, height);
  const scale = (camera.near / (radius || 1)) * 0.92;
  const [sx, sy, sz] = [
    (scale * least) / width,
    (scale * least) / height,
    -0.98 / (radius || 1) / 1.01,
  ];
  const column = ([right, up, to]: Vector) => [right * sx, up * sy, to * sz, 0];
  const [aside, up] = camera.aside;
  return Float32Array.from([
    ...column(x),
    ...column(y),
    ...column(z),
    (aside * least) / width,
    (up * least) / height,
    0,
    1,
  ]);
}
