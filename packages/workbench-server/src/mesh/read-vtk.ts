/** The first format of VTK (`.vtk`), as text or as bytes: what many solvers write, OpenFOAM's `foamToVTK` among them. */
import {
  type Cells,
  counted,
  crossedPoints,
  type Field,
  Growing,
  gridCells,
  gridPoints,
  joinCells,
  LINE,
  type Mesh,
  MeshTrouble,
  type Numbers,
  POLYGON,
  POLYHEDRON,
  STRIP,
  VERTEX,
} from "./model.js";
import { type Kind, kindNamed, numbersAt, places, SIZE } from "./numbers.js";
import { Words } from "./words.js";

/** The order in which the cells of a surface have their numbers, whatever the order in the file. */
const OF_SURFACE = ["VERTICES", "LINES", "POLYGONS", "TRIANGLE_STRIPS"] as const;
const KIND_OF = {
  VERTICES: VERTEX,
  LINES: LINE,
  POLYGONS: POLYGON,
  TRIANGLE_STRIPS: STRIP,
} as const;

type List = Pick<Cells, "offsets" | "nodes">;

export function readVtk(bytes: Uint8Array): Mesh {
  const words = new Words(bytes);
  if (!words.line().startsWith("# vtk DataFile")) throw new MeshTrouble("not");
  words.line();
  const written = (words.saying() ?? "").toUpperCase();
  if (written !== "ASCII" && written !== "BINARY") throw new MeshTrouble("not");

  const numbers = (count: number, kind: Kind): Numbers => {
    if (written === "BINARY") {
      const values = numbersAt(bytes, words.at, count, kind, false);
      words.at += count * SIZE[kind];
      return values;
    }
    // Two bytes for each number at least: a count that the file cannot hold is not made room for.
    if (count * 2 > bytes.length + 1) throw new MeshTrouble("short");
    const values = kind === "f4" ? new Float32Array(count) : new Float64Array(count);
    for (let i = 0; i < count; i++) values[i] = words.number();
    return values;
  };
  /** The lists of nodes of cells: since version 5 their ends and their nodes, and before "how many, the nodes" of each. */
  const lists = (first: number, second: number): List => {
    const from = words.at;
    const [what, kind = ""] = (words.saying() ?? "").split(/\s+/);
    if (what === "OFFSETS") {
      const offsets = places(numbers(first, kindNamed(kind)));
      const [, other = ""] = (words.saying() ?? "").split(/\s+/);
      return { offsets, nodes: places(numbers(second, kindNamed(other))) };
    }
    words.at = from;
    const all = places(numbers(second, "i4"));
    const offsets = new Uint32Array(first + 1);
    const nodes = new Uint32Array(Math.max(0, second - first));
    let at = 0;
    let to = 0;
    for (let cell = 0; cell < first; cell++) {
      const size = all[at++] ?? 0;
      if (at + size > all.length) throw new MeshTrouble("not");
      nodes.set(all.subarray(at, at + size), to);
      at += size;
      to += size;
      offsets[cell + 1] = to;
    }
    return { offsets, nodes };
  };

  let dataset = "";
  let points: Numbers = new Float32Array(0);
  let dimensions: number[] = [];
  let origin = [0, 0, 0];
  let spacing = [1, 1, 1];
  const axes: Numbers[] = [];
  const surface = new Map<string, List>();
  let list: List | undefined;
  let types: Uint8Array | undefined;
  const fields: Field[] = [];
  let on: Field["on"] = "points";
  let many = 0;
  const three = (rest: readonly string[]) => rest.slice(0, 3).map(Number);
  const add = (name: string, components: number, values: Numbers) =>
    fields.push({ name: plain(name), on, components, values });

  for (let line = words.saying(); line !== undefined; line = words.saying()) {
    const [first = "", ...rest] = line.split(/\s+/);
    const what = first.toUpperCase();
    const [name = "", second = "", third = ""] = rest;
    switch (what) {
      case "DATASET":
        dataset = name.toUpperCase();
        break;
      case "DIMENSIONS":
        dimensions = three(rest);
        break;
      case "ORIGIN":
        origin = three(rest);
        break;
      case "SPACING":
      case "ASPECT_RATIO":
        spacing = three(rest);
        break;
      case "POINTS":
        points = numbers(counted(Number(name)) * 3, kindNamed(second));
        break;
      case "X_COORDINATES":
      case "Y_COORDINATES":
      case "Z_COORDINATES":
        axes.push(numbers(counted(Number(name)), kindNamed(second)));
        break;
      case "CELLS":
        list = lists(counted(Number(name)), Number(second));
        break;
      case "CELL_TYPES":
        types = Uint8Array.from(numbers(counted(Number(name)), "i4"));
        break;
      case "VERTICES":
      case "LINES":
      case "POLYGONS":
      case "TRIANGLE_STRIPS":
        surface.set(what, lists(counted(Number(name)), Number(second)));
        break;
      case "POINT_DATA":
      case "CELL_DATA":
        on = what === "POINT_DATA" ? "points" : "cells";
        many = counted(Number(name));
        break;
      case "SCALARS": {
        const components = third === "" ? 1 : Number(third);
        const from = words.at;
        // The line of its colours may be left out.
        if (!/^LOOKUP_TABLE\b/i.test(words.saying() ?? "")) words.at = from;
        add(name, components, numbers(many * components, kindNamed(second)));
        break;
      }
      case "VECTORS":
      case "NORMALS":
        add(name, 3, numbers(many * 3, kindNamed(second)));
        break;
      case "TENSORS":
        add(name, 9, numbers(many * 9, kindNamed(second)));
        break;
      case "TENSORS6":
        add(name, 6, numbers(many * 6, kindNamed(second)));
        break;
      case "TEXTURE_COORDINATES":
        numbers(many * Number(second), kindNamed(third));
        break;
      case "COLOR_SCALARS":
        numbers(many * Number(second), written === "BINARY" ? "u1" : "f4");
        break;
      case "LOOKUP_TABLE":
        numbers(Number(second) * 4, written === "BINARY" ? "u1" : "f4");
        break;
      case "GLOBAL_IDS":
      case "PEDIGREE_IDS":
        numbers(many, kindNamed(second));
        break;
      case "FIELD":
        for (let left = Number(second); left > 0; left--) {
          let head = words.saying();
          while (head !== undefined && /^METADATA\b/i.test(head)) {
            aside(words);
            head = words.saying();
          }
          const [field = "", components = "", tuples = "", kind = ""] = (head ?? "").split(/\s+/);
          const values = numbers(Number(components) * counted(Number(tuples)), kindNamed(kind));
          // Those of the whole file (its time, its cycle) are of no point and of no cell.
          if (many > 0 && Number(tuples) === many) add(field, Number(components), values);
        }
        break;
      case "METADATA":
        aside(words);
        break;
      default:
        throw new MeshTrouble("kind", first.slice(0, 40));
    }
  }

  switch (dataset) {
    case "UNSTRUCTURED_GRID":
      if (list === undefined || types === undefined) throw new MeshTrouble("empty");
      return { points, cells: withFaces(types, list), fields };
    case "POLYDATA":
      return {
        points,
        cells: joinCells(
          OF_SURFACE.flatMap((kind) => {
            const one = surface.get(kind);
            if (one === undefined) return [];
            const count = Math.max(0, one.offsets.length - 1);
            return [
              { cells: { ...one, types: new Uint8Array(count).fill(KIND_OF[kind]) }, from: 0 },
            ];
          }),
        ),
        fields,
      };
    case "STRUCTURED_GRID":
      return { points, cells: gridCells(dimensions), fields };
    case "STRUCTURED_POINTS":
      return {
        points: gridPoints(dimensions, [0, 0, 0], origin, spacing),
        cells: gridCells(dimensions),
        fields,
      };
    case "RECTILINEAR_GRID": {
      const [x, y, z] = axes;
      if (x === undefined || y === undefined || z === undefined) throw new MeshTrouble("short");
      return { points: crossedPoints(x, y, z), cells: gridCells(dimensions), fields };
    }
    default:
      throw new MeshTrouble("kind", dataset);
  }
}

/** What is said about a field, until an empty line. */
function aside(words: Words): void {
  while (words.at < words.end && words.line().trim() !== "");
}

/** A name as a person wrote it: spaces and the like are written `%20` in the file. */
function plain(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** The list of a cell with any number of faces is not of nodes: it is "how many faces, and of each how many nodes, the nodes". */
function withFaces(types: Uint8Array, { offsets, nodes }: List): Cells {
  if (offsets.length !== types.length + 1) throw new MeshTrouble("not");
  if (!types.includes(POLYHEDRON)) return { types, offsets, nodes };
  const runs = new Growing();
  const ends = new Uint32Array(types.length + 1);
  const own = new Growing();
  const starts = new Uint32Array(types.length + 1);
  for (let cell = 0; cell < types.length; cell++) {
    const from = offsets[cell] ?? 0;
    const end = offsets[cell + 1] ?? 0;
    if (types[cell] !== POLYHEDRON) for (let i = from; i < end; i++) own.push(nodes[i] ?? 0);
    else {
      const seen = new Set<number>();
      for (let i = from + 1; i < end; ) {
        const size = nodes[i] ?? 0;
        if (i + size + 1 > end) throw new MeshTrouble("not");
        runs.push(size);
        for (let k = 1; k <= size; k++) {
          const node = nodes[i + k] ?? 0;
          runs.push(node);
          seen.add(node);
        }
        i += size + 1;
      }
      for (const node of seen) own.push(node);
    }
    ends[cell + 1] = runs.length;
    starts[cell + 1] = own.length;
  }
  return { types, offsets: starts, nodes: own.done(), faces: { offsets: ends, runs: runs.done() } };
}
