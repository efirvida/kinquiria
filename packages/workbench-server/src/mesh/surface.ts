/**
 * What is seen of a mesh: the outside of its solid cells, its flat cells and its lines; and what a plane cuts of the
 * solid ones. Of a volume of millions of cells only this goes to the page.
 */
import { type Field, Growing, type Mesh, POLYHEDRON } from "./model.js";

/** The faces of the solid cells, by their corners: the nodes in the middle of an edge or a face are not looked at. */
const TETRA = [
  [0, 1, 3],
  [1, 2, 3],
  [2, 0, 3],
  [0, 2, 1],
];
const VOXEL = [
  [0, 2, 6, 4],
  [1, 5, 7, 3],
  [0, 4, 5, 1],
  [2, 3, 7, 6],
  [0, 1, 3, 2],
  [4, 6, 7, 5],
];
const BOX = [
  [0, 4, 7, 3],
  [1, 2, 6, 5],
  [0, 1, 5, 4],
  [3, 7, 6, 2],
  [0, 3, 2, 1],
  [4, 5, 6, 7],
];
const WEDGE = [
  [0, 1, 2],
  [3, 5, 4],
  [0, 3, 4, 1],
  [1, 4, 5, 2],
  [2, 5, 3, 0],
];
const PYRAMID = [
  [0, 3, 2, 1],
  [0, 1, 4],
  [1, 2, 4],
  [2, 3, 4],
  [3, 0, 4],
];
/** A prism over a polygon of `n` corners. */
const prism = (n: number): number[][] => {
  const round = Array.from({ length: n }, (_, i) => i);
  return [
    [...round].reverse(),
    round.map((i) => i + n),
    ...round.map((i) => [i, (i + 1) % n, ((i + 1) % n) + n, i + n]),
  ];
};
const SOLID: Readonly<Record<number, readonly (readonly number[])[]>> = {
  10: TETRA,
  11: VOXEL,
  12: BOX,
  13: WEDGE,
  14: PYRAMID,
  15: prism(5),
  16: prism(6),
  24: TETRA,
  25: BOX,
  26: WEDGE,
  27: PYRAMID,
  29: BOX,
  31: WEDGE,
  32: WEDGE,
  33: BOX,
  37: PYRAMID,
  71: TETRA,
  72: BOX,
  73: WEDGE,
  74: PYRAMID,
};
/** How many of the nodes of a flat cell are its corners; 0, all of them. */
const FLAT: Readonly<Record<number, number>> = {
  5: 3,
  7: 0,
  8: 4,
  9: 4,
  22: 3,
  23: 4,
  28: 4,
  30: 4,
  34: 3,
  69: 3,
  70: 4,
};
const STRIP = 6;
const PIXEL = 8;
/** Lines whose first two nodes are their ends; 4 is one with any number of nodes. */
const LINES = new Set([3, 21, 35, 68]);
const LONG_LINE = 4;

/** Triangles, and lines, over points that are only those that are used. */
export interface Shape {
  /** x, y, z of each point, from the middle of the mesh: near zero, where the numbers of a page are exact enough. */
  readonly positions: Float32Array;
  readonly triangles: Uint32Array;
  /** Of each triangle, which sides are sides of a face of the mesh: 1 the first, 2 the second, 4 the third. */
  readonly edges: Uint8Array;
  readonly lines: Uint32Array;
  /** The point of the mesh that each point is; or the two it is between, and how far from the first. */
  readonly from: Uint32Array;
  readonly between?: { readonly to: Uint32Array; readonly far: Float32Array };
  /** The cell of each triangle, and then of each line. */
  readonly cells: Uint32Array;
}

/** The nodes of face `face` of a solid cell, or none when it has no more. */
function faceOf({ cells }: Mesh, cell: number, face: number, into: number[]): boolean {
  into.length = 0;
  const type = cells.types[cell] ?? 0;
  if (type === POLYHEDRON) {
    const runs = cells.faces?.runs;
    if (runs === undefined) return false;
    let at = cells.faces?.offsets[cell] ?? 0;
    const end = cells.faces?.offsets[cell + 1] ?? 0;
    for (let i = 0; i < face && at < end; i++) at += (runs[at] ?? 0) + 1;
    if (at >= end) return false;
    for (let k = 1; k <= (runs[at] ?? 0); k++) into.push(runs[at + k] ?? 0);
    return true;
  }
  const corners = SOLID[type]?.[face];
  if (corners === undefined) return false;
  const from = cells.offsets[cell] ?? 0;
  if (from + corners.length > (cells.offsets[cell + 1] ?? 0)) return false;
  for (const corner of corners) into.push(cells.nodes[from + corner] ?? 0);
  return true;
}
export const isSolid = ({ cells }: Mesh, cell: number): boolean => {
  const type = cells.types[cell] ?? 0;
  return type === POLYHEDRON || SOLID[type] !== undefined;
};
export const hasSolid = (mesh: Mesh): boolean =>
  mesh.cells.types.some((_, cell) => isSolid(mesh, cell));

/** Triangles as they are found: a face is a fan from its first corner. */
class Faces {
  readonly triangles = new Growing();
  readonly edges = new Growing();
  readonly cells = new Growing();
  add(face: ArrayLike<number>, cell: number): void {
    const n = face.length;
    for (let i = 1; i + 1 < n; i++) {
      this.triangles.push(face[0] ?? 0);
      this.triangles.push(face[i] ?? 0);
      this.triangles.push(face[i + 1] ?? 0);
      this.edges.push((i === 1 ? 1 : 0) | 2 | (i === n - 2 ? 4 : 0));
      this.cells.push(cell);
    }
  }
}

/**
 * The faces that only one solid cell has. Two cells share a face when it has the same nodes: it is known by how many
 * they are, the least, the greatest, their sum and the sum of their squares, and it goes as soon as its pair is found,
 * so that only those that wait are in memory.
 */
function outside(mesh: Mesh, out: Faces): void {
  const heads = new Int32Array(mesh.points.length / 3).fill(-1);
  let room = 1 << 14;
  let cells = new Uint32Array(room);
  let faces = new Uint32Array(room);
  let next = new Int32Array(room);
  let most = new Uint32Array(room);
  let sums = new Float64Array(room);
  let squares = new Float64Array(room);
  let used = 0;
  let free = -1;
  const grow = () => {
    room *= 2;
    const wider = <T extends Uint32Array | Int32Array | Float64Array>(old: T): T => {
      const more = new (old.constructor as new (size: number) => T)(room);
      more.set(old);
      return more;
    };
    cells = wider(cells);
    faces = wider(faces);
    next = wider(next);
    most = wider(most);
    sums = wider(sums);
    squares = wider(squares);
  };
  const nodes: number[] = [];
  for (let cell = 0; cell < mesh.cells.types.length; cell++) {
    if (!isSolid(mesh, cell)) continue;
    for (let face = 0; faceOf(mesh, cell, face, nodes); face++) {
      let least = Infinity;
      let greatest = 0;
      let sum = 0;
      let square = 0;
      for (const node of nodes) {
        if (node < least) least = node;
        if (node > greatest) greatest = node;
        sum += node;
        square += node * node;
      }
      if (nodes.length < 3) continue;
      let before = -1;
      let at = heads[least] ?? -1;
      while (at >= 0 && !(most[at] === greatest && sums[at] === sum && squares[at] === square)) {
        before = at;
        at = next[at] ?? -1;
      }
      if (at >= 0) {
        if (before < 0) heads[least] = next[at] ?? -1;
        else next[before] = next[at] ?? -1;
        next[at] = free;
        free = at;
        continue;
      }
      let slot = free;
      if (slot >= 0) free = next[slot] ?? -1;
      else {
        if (used === room) grow();
        slot = used++;
      }
      cells[slot] = cell;
      faces[slot] = face;
      most[slot] = greatest;
      sums[slot] = sum;
      squares[slot] = square;
      next[slot] = heads[least] ?? -1;
      heads[least] = slot;
    }
  }
  for (const head of heads)
    for (let at = head; at >= 0; at = next[at] ?? -1) {
      const cell = cells[at] ?? 0;
      faceOf(mesh, cell, faces[at] ?? 0, nodes);
      out.add(nodes, cell);
    }
}

/** The box a mesh is in; a point with no place is not looked at. */
export function boxOf({ points }: Mesh): { low: number[]; high: number[] } {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i++) {
    const value = points[i] ?? 0;
    const axis = i % 3;
    if (value < (low[axis] ?? 0)) low[axis] = value;
    if (value > (high[axis] ?? 0) && value !== Infinity) high[axis] = value;
  }
  return low.every(Number.isFinite) && high.every(Number.isFinite)
    ? { low, high }
    : { low: [0, 0, 0], high: [0, 0, 0] };
}
export const middleOf = ({ low, high }: ReturnType<typeof boxOf>): number[] =>
  low.map((value, axis) => (value + (high[axis] ?? 0)) / 2);

/** What is drawn of the whole mesh. A mesh of points alone has every point in `from`, and no triangle and no line. */
export function surfaceOf(mesh: Mesh, middle: readonly number[]): Shape {
  const { types, offsets, nodes } = mesh.cells;
  const out = new Faces();
  outside(mesh, out);
  const lines = new Growing();
  const ofLines = new Growing();
  for (let cell = 0; cell < types.length; cell++) {
    const type = types[cell] ?? 0;
    const from = offsets[cell] ?? 0;
    const own = nodes.subarray(from, offsets[cell + 1]);
    const corners = FLAT[type];
    if (corners !== undefined) {
      if (own.length < corners) continue;
      const face = corners === 0 ? own : own.subarray(0, corners);
      out.add(
        type === PIXEL ? [face[0] ?? 0, face[1] ?? 0, face[3] ?? 0, face[2] ?? 0] : face,
        cell,
      );
    } else if (type === STRIP)
      for (let i = 0; i + 2 < own.length; i++)
        out.add(
          i % 2 === 0 ? own.subarray(i, i + 3) : [own[i + 1] ?? 0, own[i] ?? 0, own[i + 2] ?? 0],
          cell,
        );
    else if (type === LONG_LINE || LINES.has(type)) {
      const last = type === LONG_LINE ? own.length : 2;
      for (let i = 0; i + 1 < last && i + 1 < own.length; i++) {
        lines.push(own[i] ?? 0);
        lines.push(own[i + 1] ?? 0);
        ofLines.push(cell);
      }
    }
  }
  const triangles = out.triangles.done();
  const pairs = lines.done();
  const bare = triangles.length === 0 && pairs.length === 0;
  const count = mesh.points.length / 3;
  const now = new Int32Array(count).fill(-1);
  const used = new Growing();
  const name = (list: Uint32Array) => {
    for (let i = 0; i < list.length; i++) {
      const node = list[i] ?? 0;
      if ((now[node] ?? 0) < 0) {
        now[node] = used.length;
        used.push(node);
      }
      list[i] = now[node] ?? 0;
    }
  };
  name(triangles);
  name(pairs);
  const from = bare ? Uint32Array.from({ length: count }, (_, i) => i) : used.done();
  const positions = new Float32Array(from.length * 3);
  for (let i = 0; i < from.length; i++)
    for (let axis = 0; axis < 3; axis++)
      positions[i * 3 + axis] = (mesh.points[(from[i] ?? 0) * 3 + axis] ?? 0) - (middle[axis] ?? 0);
  const cells = new Uint32Array(out.cells.length + ofLines.length);
  cells.set(out.cells.done());
  cells.set(ofLines.done(), out.cells.length);
  return {
    positions,
    triangles,
    edges: Uint8Array.from(out.edges.done()),
    lines: pairs,
    from,
    cells,
  };
}

/**
 * What the plane at `at` of an axis cuts of the solid cells: of each cell, the polygon through the places where its edges
 * cross the plane, in order around their middle. It is so for any cell with no hollow, whatever its faces.
 */
export function cutOf(mesh: Mesh, middle: readonly number[], axis: number, at: number): Shape {
  const { points, cells } = mesh;
  const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as const;
  const count = points.length / 3;
  const above = new Uint8Array(count);
  for (let i = 0; i < count; i++) above[i] = (points[i * 3 + axis] ?? 0) >= at ? 1 : 0;
  const out = new Faces();
  const from = new Growing();
  const to = new Growing();
  const far: number[] = [];
  const places: number[] = [];
  /** The points that are made, by the two nodes of their edge: cells that share an edge share its point. */
  const made = new Map<number, number>();
  const nodes: number[] = [];
  const own: number[] = [];
  const place = (node: number, on: number) => points[node * 3 + on] ?? 0;
  for (let cell = 0; cell < cells.types.length; cell++) {
    if (!isSolid(mesh, cell)) continue;
    const first = cells.offsets[cell] ?? 0;
    const end = cells.offsets[cell + 1] ?? 0;
    const side = above[cells.nodes[first] ?? 0];
    let crossed = false;
    for (let i = first + 1; i < end && !crossed; i++) crossed = above[cells.nodes[i] ?? 0] !== side;
    if (!crossed) continue;
    own.length = 0;
    for (let face = 0; faceOf(mesh, cell, face, nodes); face++)
      for (let i = 0; i < nodes.length; i++) {
        const one = nodes[i] ?? 0;
        const other = nodes[(i + 1) % nodes.length] ?? 0;
        if (above[one] === above[other]) continue;
        const [a, b] = one < other ? [one, other] : [other, one];
        const key = a * count + b;
        let point = made.get(key);
        if (point === undefined) {
          point = from.length;
          made.set(key, point);
          const t = (at - place(a, axis)) / (place(b, axis) - place(a, axis));
          from.push(a);
          to.push(b);
          far.push(t);
          for (let on = 0; on < 3; on++)
            places.push(
              (on === axis ? at : place(a, on) + t * (place(b, on) - place(a, on))) -
                (middle[on] ?? 0),
            );
        }
        if (!own.includes(point)) own.push(point);
      }
    if (own.length < 3) continue;
    const mean = (on: number) =>
      own.reduce((sum, point) => sum + (places[point * 3 + on] ?? 0), 0) / own.length;
    const [mu, mv] = [mean(u), mean(v)];
    const angle = (point: number) =>
      Math.atan2((places[point * 3 + v] ?? 0) - mv, (places[point * 3 + u] ?? 0) - mu);
    out.add(
      [...own].sort((a, b) => angle(a) - angle(b)),
      cell,
    );
  }
  return {
    positions: Float32Array.from(places),
    triangles: out.triangles.done(),
    edges: Uint8Array.from(out.edges.done()),
    lines: new Uint32Array(0),
    from: from.done(),
    between: { to: to.done(), far: Float32Array.from(far) },
    cells: out.cells.done(),
  };
}

/** The most triangles that are drawn as they are. */
export const MOST_DRAWN = 600_000;
/**
 * A shape of more triangles than can be drawn well, with less detail: the points of each small box are one. Its sides are
 * not those of the mesh any more, so none is marked.
 */
export function thinned(shape: Shape, most = MOST_DRAWN): Shape {
  if (shape.triangles.length / 3 <= most) return shape;
  const { positions, triangles } = shape;
  let widest = 0;
  // A point that is not a number is nowhere: what has one of its corners there is not drawn.
  for (const value of positions)
    if (Number.isFinite(value)) widest = Math.max(widest, Math.abs(value));
  const nowhere = (point: number) =>
    !Number.isFinite(
      (positions[point * 3] ?? 0) +
        (positions[point * 3 + 1] ?? 0) +
        (positions[point * 3 + 2] ?? 0),
    );
  for (let steps = 720; ; steps = Math.floor(steps * 0.7)) {
    const box = (widest * 2 || 1) / steps;
    const first = new Map<number, number>();
    const now = new Uint32Array(positions.length / 3);
    for (let i = 0; i < now.length; i++) {
      const at = (axis: number) => Math.floor(((positions[i * 3 + axis] ?? 0) + widest) / box);
      const key = (at(0) * 2048 + at(1)) * 2048 + at(2);
      const same = first.get(key);
      if (same === undefined) first.set(key, i);
      now[i] = same ?? i;
    }
    const kept = new Growing();
    const cells = new Growing();
    for (let i = 0; i < triangles.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => now[triangles[i + k] ?? 0] ?? 0) as [
        number,
        number,
        number,
      ];
      if (a === b || b === c || a === c || nowhere(a) || nowhere(b) || nowhere(c)) continue;
      kept.push(a);
      kept.push(b);
      kept.push(c);
      cells.push(shape.cells[i / 3] ?? 0);
    }
    if (kept.length / 3 > most && steps > 16) continue;
    for (let i = triangles.length / 3; i < shape.cells.length; i++) cells.push(shape.cells[i] ?? 0);
    return onlyUsed({
      ...shape,
      triangles: kept.done(),
      edges: new Uint8Array(kept.length / 3),
      cells: cells.done(),
    });
  }
}

/** The same shape with no point that nothing is drawn with. */
function onlyUsed(shape: Shape): Shape {
  const { positions, from, between } = shape;
  const now = new Int32Array(from.length).fill(-1);
  const used = new Growing();
  const renamed = (list: Uint32Array) =>
    list.map((point) => {
      if ((now[point] ?? 0) < 0) {
        now[point] = used.length;
        used.push(point);
      }
      return now[point] ?? 0;
    });
  const triangles = renamed(shape.triangles);
  const lines = renamed(shape.lines);
  const kept = used.done();
  const places = new Float32Array(kept.length * 3);
  kept.forEach((point, i) => {
    places.set(positions.subarray(point * 3, point * 3 + 3), i * 3);
  });
  return {
    ...shape,
    triangles,
    lines,
    positions: places,
    from: kept.map((point) => from[point] ?? 0),
    ...(between !== undefined && {
      between: {
        to: kept.map((point) => between.to[point] ?? 0),
        far: Float32Array.from(kept, (point) => between.far[point] ?? 0),
      },
    }),
  };
}

/** One number of each point or cell: a component of the field, or its size when it has several and none is asked. */
export function numberOf(
  { components, values }: Field,
  component?: number,
): (index: number) => number {
  if (component !== undefined || components === 1)
    return (index) => values[index * components + (component ?? 0)] ?? Number.NaN;
  return (index) => {
    let sum = 0;
    for (let k = 0; k < components; k++) sum += (values[index * components + k] ?? Number.NaN) ** 2;
    return Math.sqrt(sum);
  };
}

/** The least and the greatest of a field in the whole mesh; nothing when it has no number. */
export function rangeOf(
  field: Field,
  component?: number,
): { min: number; max: number } | undefined {
  const at = numberOf(field, component);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < field.values.length / field.components; i++) {
    const value = at(i);
    if (!Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return min <= max ? { min, max } : undefined;
}

/** The numbers of a field where a shape is drawn: of each of its points, or of each triangle and then of each line. */
export function valuesOn(shape: Shape, field: Field, component?: number): Float32Array {
  const at = numberOf(field, component);
  if (field.on === "cells") return Float32Array.from(shape.cells, at);
  const { from, between } = shape;
  if (between === undefined) return Float32Array.from(from, at);
  return Float32Array.from(from, (one, i) => {
    const far = between.far[i] ?? 0;
    return at(one) * (1 - far) + at(between.to[i] ?? 0) * far;
  });
}
