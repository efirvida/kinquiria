/** PLY: points and faces with any numbers beside them, as text or as bytes. */
import {
  type Cells,
  counted,
  type Field,
  Growing,
  type Mesh,
  MeshTrouble,
  POLYGON,
  VERTEX,
} from "./model.js";
import { type Kind, kindNamed, SIZE } from "./numbers.js";
import { Words } from "./words.js";

interface Property {
  readonly name: string;
  readonly kind: Kind;
  /** The kind of the number that says how long a list is. */
  readonly list?: Kind;
}
interface Element {
  readonly name: string;
  readonly count: number;
  readonly properties: Property[];
}

export function readPly(bytes: Uint8Array): Mesh {
  const words = new Words(bytes);
  if (words.line().trim() !== "ply") throw new MeshTrouble("not");
  const elements: Element[] = [];
  let format = "";
  for (;;) {
    const line = words.saying();
    if (line === undefined) throw new MeshTrouble("short");
    const [what, ...rest] = line.split(/\s+/);
    if (what === "end_header") break;
    if (what === "format") format = rest[0] ?? "";
    else if (what === "element")
      elements.push({ name: rest[0] ?? "", count: counted(Number(rest[1])), properties: [] });
    else if (what === "property")
      elements.at(-1)?.properties.push(
        rest[0] === "list"
          ? {
              list: kindNamed(rest[1] ?? ""),
              kind: kindNamed(rest[2] ?? ""),
              name: rest[3] ?? "",
            }
          : { kind: kindNamed(rest[0] ?? ""), name: rest[1] ?? "" },
      );
  }
  const little = format === "binary_little_endian";
  if (!little && format !== "binary_big_endian" && format !== "ascii")
    throw new MeshTrouble("kind", format);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = words.at;
  const read = (kind: Kind): number => {
    if (format === "ascii") return words.number();
    const from = at;
    at += SIZE[kind];
    if (at > bytes.length) throw new MeshTrouble("short");
    switch (kind) {
      case "i1":
        return view.getInt8(from);
      case "u1":
        return view.getUint8(from);
      case "i2":
        return view.getInt16(from, little);
      case "u2":
        return view.getUint16(from, little);
      case "i4":
        return view.getInt32(from, little);
      case "u4":
        return view.getUint32(from, little);
      case "i8":
        return Number(view.getBigInt64(from, little));
      case "u8":
        return Number(view.getBigUint64(from, little));
      case "f4":
        return view.getFloat32(from, little);
      case "f8":
        return view.getFloat64(from, little);
    }
  };

  let points = new Float64Array(0);
  let cells: Cells | undefined;
  const fields: Field[] = [];
  for (const { name, count, properties } of elements) {
    const on = name === "vertex" ? "points" : name === "face" ? "cells" : undefined;
    const singles = properties.filter(({ list }) => list === undefined);
    const columns = new Map(
      on === undefined ? [] : singles.map((one) => [one.name, new Float64Array(count)] as const),
    );
    const nodes = new Growing();
    const offsets = new Growing();
    offsets.push(0);
    for (let row = 0; row < count; row++) {
      for (const property of properties) {
        if (property.list === undefined) {
          const value = read(property.kind);
          const column = columns.get(property.name);
          if (column !== undefined) column[row] = value;
          continue;
        }
        const names = on === "cells" && /^vertex_ind(ex|ices)$/.test(property.name);
        for (let left = read(property.list); left > 0; left--) {
          const value = read(property.kind);
          if (names) nodes.push(value);
        }
      }
      offsets.push(nodes.length);
    }
    if (on === "points") {
      const [x, y, z] = ["x", "y", "z"].map((axis) => columns.get(axis));
      if (x === undefined || y === undefined || z === undefined) throw new MeshTrouble("not");
      points = new Float64Array(count * 3);
      for (let i = 0; i < count; i++) points.set([x[i] ?? 0, y[i] ?? 0, z[i] ?? 0], i * 3);
      for (const axis of ["x", "y", "z"]) columns.delete(axis);
    } else if (on === "cells")
      cells = {
        types: new Uint8Array(count).fill(POLYGON),
        offsets: offsets.done(),
        nodes: nodes.done(),
      };
    if (on !== undefined)
      for (const [name, values] of columns) fields.push({ name, on, components: 1, values });
  }
  const count = points.length / 3;
  // A cloud of points has no faces: each point is drawn.
  if (cells === undefined || cells.types.length === 0)
    cells = {
      types: new Uint8Array(count).fill(VERTEX),
      offsets: Uint32Array.from({ length: count + 1 }, (_, i) => i),
      nodes: Uint32Array.from({ length: count }, (_, i) => i),
    };
  return { points, cells, fields };
}
