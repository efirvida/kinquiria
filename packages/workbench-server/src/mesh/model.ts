/**
 * A mesh as its viewer needs it (ADR-0060 §10): points, cells over them, and the numbers written on the points or on the
 * cells. Every reader of a format gives this, and what is drawn is made from this alone.
 */

export type Numbers =
  | Float32Array
  | Float64Array
  | Int8Array
  | Uint8Array
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array;

/** Numbers of the file: `components` of them for each point, or for each cell. */
export interface Field {
  readonly name: string;
  readonly on: "points" | "cells";
  readonly components: number;
  readonly values: Numbers;
}

/** Cells with the numbers that VTK gives to their kinds. The nodes of cell `i` go from `offsets[i]` to `offsets[i + 1]`. */
export interface Cells {
  readonly types: Uint8Array;
  readonly offsets: Uint32Array;
  readonly nodes: Uint32Array;
  /** The faces of the cells with any number of them (kind 42): of cell `i`, a run of "how many nodes, the nodes". */
  readonly faces?: { readonly offsets: Uint32Array; readonly runs: Uint32Array };
}

export interface Mesh {
  /** x, y, z of each point. */
  readonly points: Numbers;
  readonly cells: Cells;
  readonly fields: readonly Field[];
}

export type Trouble =
  /** It is not what its name says. */
  | "not"
  /** It ends before what it says it has. */
  | "short"
  /** It has something that is not read; `what` names it. */
  | "kind"
  /** More than what can be drawn. */
  | "large"
  | "empty";

/** Why a file cannot be drawn. The service says it in a sentence. */
export class MeshTrouble extends Error {
  readonly why: Trouble;
  readonly what: string;
  constructor(why: Trouble, what = "") {
    super(what === "" ? why : `${why}: ${what}`);
    this.why = why;
    this.what = what;
  }
}

/** The most points or cells: what is made of them has to fit in the memory of the computer of a person. */
export const MOST = 40_000_000;

/** A count that a file says, before anything is made with it. */
export function counted(value: number): number {
  if (!Number.isInteger(value) || value < 0) throw new MeshTrouble("not");
  if (value > MOST) throw new MeshTrouble("large");
  return value;
}

/** A list of whole numbers that grows. */
export class Growing {
  #kept = new Uint32Array(1024);
  length = 0;
  push(value: number): void {
    if (this.length === this.#kept.length) {
      const more = new Uint32Array(this.length * 2);
      more.set(this.#kept);
      this.#kept = more;
    }
    this.#kept[this.length++] = value;
  }
  done(): Uint32Array {
    return this.#kept.slice(0, this.length);
  }
}

/** The kinds of cells this code names; the rest are in `surface.ts`. */
export const VERTEX = 1;
export const LINE = 4;
export const TRIANGLE = 5;
export const STRIP = 6;
export const POLYGON = 7;
export const QUAD = 9;
export const HEXAHEDRON = 12;
export const POLYHEDRON = 42;

/** Cells of one kind with the same number of nodes each. */
export function evenCells(type: number, size: number, nodes: Uint32Array): Cells {
  const count = Math.floor(nodes.length / size);
  return {
    types: new Uint8Array(count).fill(type),
    offsets: Uint32Array.from({ length: count + 1 }, (_, at) => at * size),
    nodes,
  };
}

/** The cells of a grid of `nx` by `ny` by `nz` points, x first: boxes, or squares or lines when it is flat. */
export function gridCells(dimensions: readonly number[]): Cells {
  const [nx = 1, ny = 1, nz = 1] = dimensions.map((value) => counted(value));
  const wide = [nx, ny, nz].map((n) => Math.max(1, n - 1)) as [number, number, number];
  const step = [1, nx, nx * ny];
  const free = [nx, ny, nz].flatMap((n, axis) => (n > 1 ? [step[axis] ?? 1] : []));
  const count = counted(wide[0] * wide[1] * wide[2]);
  if (count > MOST / 4) throw new MeshTrouble("large");
  const [a = 0, b = 0, c = 0] = free;
  const corners =
    free.length === 3
      ? [0, a, a + b, b, c, a + c, a + b + c, b + c]
      : free.length === 2
        ? [0, a, a + b, b]
        : [0, a];
  const size = corners.length;
  const nodes = new Uint32Array(count * size);
  let to = 0;
  for (let k = 0; k < wide[2]; k++)
    for (let j = 0; j < wide[1]; j++)
      for (let i = 0; i < wide[0]; i++) {
        const at = i + j * nx + k * nx * ny;
        for (const corner of corners) nodes[to++] = at + corner;
      }
  return evenCells(size === 8 ? HEXAHEDRON : size === 4 ? QUAD : LINE, size, nodes);
}

/** The points of a regular grid; `turn`, the three directions of its axes one after the other, when it is turned. */
export function gridPoints(
  dimensions: readonly number[],
  first: readonly number[],
  origin: readonly number[],
  spacing: readonly number[],
  turn: readonly number[] = [1, 0, 0, 0, 1, 0, 0, 0, 1],
): Float64Array {
  const [nx = 1, ny = 1, nz = 1] = dimensions;
  const points = new Float64Array(counted(nx * ny * nz) * 3);
  let to = 0;
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const along = [i, j, k].map((n, axis) => (n + (first[axis] ?? 0)) * (spacing[axis] ?? 1));
        for (let axis = 0; axis < 3; axis++)
          points[to++] =
            (origin[axis] ?? 0) +
            (turn[axis * 3] ?? 0) * (along[0] ?? 0) +
            (turn[axis * 3 + 1] ?? 0) * (along[1] ?? 0) +
            (turn[axis * 3 + 2] ?? 0) * (along[2] ?? 0);
      }
  return points;
}

/** The points of a grid whose lines are at the places of three lists. */
export function crossedPoints(xs: Numbers, ys: Numbers, zs: Numbers): Float64Array {
  const points = new Float64Array(counted(xs.length * ys.length * zs.length) * 3);
  let to = 0;
  for (const z of zs)
    for (const y of ys)
      for (const x of xs) {
        points[to++] = x;
        points[to++] = y;
        points[to++] = z;
      }
  return points;
}

/** Several lists of cells one after the other; `from`, the first point of each. */
export function joinCells(parts: readonly { cells: Cells; from: number }[]): Cells {
  const only = parts[0];
  if (parts.length === 1 && only?.from === 0) return only.cells;
  const sum = (of: (cells: Cells) => number) => parts.reduce((n, { cells }) => n + of(cells), 0);
  const count = counted(sum((cells) => cells.types.length));
  const types = new Uint8Array(count);
  const offsets = new Uint32Array(count + 1);
  const nodes = new Uint32Array(sum((cells) => cells.nodes.length));
  const some = parts.some(({ cells }) => cells.faces !== undefined);
  const faceOffsets = new Uint32Array(some ? count + 1 : 0);
  const runs = new Uint32Array(sum((cells) => cells.faces?.runs.length ?? 0));
  let cell = 0;
  let node = 0;
  let run = 0;
  for (const { cells, from } of parts) {
    types.set(cells.types, cell);
    for (let i = 0; i < cells.types.length; i++) {
      offsets[cell + i + 1] = node + (cells.offsets[i + 1] ?? 0);
      if (some) faceOffsets[cell + i + 1] = run + (cells.faces?.offsets[i + 1] ?? 0);
    }
    for (let i = 0; i < cells.nodes.length; i++) nodes[node + i] = (cells.nodes[i] ?? 0) + from;
    if (cells.faces !== undefined) {
      const theirs = cells.faces.runs;
      for (let i = 0; i < theirs.length; ) {
        const size = theirs[i] ?? 0;
        runs[run + i] = size;
        for (let k = 1; k <= size; k++) runs[run + i + k] = (theirs[i + k] ?? 0) + from;
        i += size + 1;
      }
      run += theirs.length;
    }
    cell += cells.types.length;
    node += cells.nodes.length;
  }
  return { types, offsets, nodes, ...(some && { faces: { offsets: faceOffsets, runs } }) };
}

/** The pieces a file is written in, as one mesh: with the fields that every piece has. */
export function joinMeshes(pieces: readonly Mesh[]): Mesh {
  const [first, ...rest] = pieces;
  if (first === undefined) throw new MeshTrouble("empty");
  if (rest.length === 0) return first;
  const total = pieces.reduce((n, { points }) => n + points.length, 0);
  const points = new Float64Array(counted(total / 3) * 3);
  const parts: { cells: Cells; from: number }[] = [];
  let at = 0;
  for (const piece of pieces) {
    points.set(piece.points, at);
    parts.push({ cells: piece.cells, from: at / 3 });
    at += piece.points.length;
  }
  const fields = first.fields.flatMap((field): Field[] => {
    const same = pieces.map(({ fields: theirs }) =>
      theirs.find(
        ({ name, on, components }) =>
          name === field.name && on === field.on && components === field.components,
      ),
    );
    const values = new Float64Array(same.reduce((n, one) => n + (one?.values.length ?? 0), 0));
    let to = 0;
    for (const one of same) {
      if (one === undefined) return [];
      values.set(one.values, to);
      to += one.values.length;
    }
    return [{ ...field, values }];
  });
  return { points, cells: joinCells(parts), fields };
}

/** The mesh as a reader made it, or why it cannot be drawn: every cell names points that there are. */
export function sound(mesh: Mesh): Mesh {
  const count = mesh.points.length / 3;
  if (count === 0) throw new MeshTrouble("empty");
  const { nodes, offsets, types, faces } = mesh.cells;
  for (let i = 0; i < nodes.length; i++) if ((nodes[i] ?? 0) >= count) throw new MeshTrouble("not");
  for (let i = 0; i < types.length; i++)
    if ((offsets[i + 1] ?? 0) < (offsets[i] ?? 0) || (offsets[i + 1] ?? 0) > nodes.length)
      throw new MeshTrouble("not");
  if (faces !== undefined)
    for (let cell = 0; cell < types.length; cell++) {
      const end = faces.offsets[cell + 1] ?? 0;
      if (end > faces.runs.length) throw new MeshTrouble("not");
      let at = faces.offsets[cell] ?? 0;
      while (at < end) {
        const size = faces.runs[at] ?? 0;
        if (at + size + 1 > end) throw new MeshTrouble("not");
        for (let k = 1; k <= size; k++)
          if ((faces.runs[at + k] ?? 0) >= count) throw new MeshTrouble("not");
        at += size + 1;
      }
    }
  const fields = mesh.fields.filter(
    ({ on, components, values }) =>
      components > 0 && values.length === components * (on === "points" ? count : types.length),
  );
  return { ...mesh, fields };
}
