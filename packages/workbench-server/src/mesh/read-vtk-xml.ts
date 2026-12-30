/** The XML formats of VTK (`.vtu`, `.vtp`, `.vts`, `.vtr`, `.vti`), with their numbers as text, in the text, or after it. */
import { inflateSync } from "node:zlib";
import { openLz4 } from "./lz4.js";
import {
  type Cells,
  counted,
  crossedPoints,
  type Field,
  Growing,
  gridCells,
  gridPoints,
  joinCells,
  joinMeshes,
  LINE,
  type Mesh,
  MeshTrouble,
  type Numbers,
  POLYGON,
  POLYHEDRON,
  STRIP,
  VERTEX,
} from "./model.js";
import { kindNamed, numbersAt, places, SIZE } from "./numbers.js";
import { Words } from "./words.js";

interface Tag {
  readonly name: string;
  readonly said: ReadonlyMap<string, string>;
  readonly inside: Tag[];
  /** Where its own text begins and ends in the file: until what is said about it, in tags inside, if any. */
  readonly from: number;
  to: number;
}

const LESS = 60;
const MORE = 62;
/** Of one tag: longer is not one. */
const MAX_TAG = 64 * 1024;
/** Of one array, once it is opened. */
const MOST_BYTES = 2 ** 31;

const unescaped = (text: string): string =>
  text.replace(/&(lt|gt|amp|quot|apos);/g, (_, name: string) =>
    name === "lt" ? "<" : name === "gt" ? ">" : name === "amp" ? "&" : name === "quot" ? '"' : "'",
  );

/** The tags of the file; what is after `<AppendedData>` is bytes and is not looked at. */
function tagsOf(bytes: Buffer): Tag {
  const root: Tag = { name: "", said: new Map(), inside: [], from: 0, to: bytes.length };
  const open: Tag[] = [root];
  for (let at = bytes.indexOf(LESS); at >= 0; ) {
    const end = bytes.indexOf(MORE, at);
    if (end < 0) throw new MeshTrouble("short");
    if (end - at > MAX_TAG) throw new MeshTrouble("not");
    const text = bytes.toString("utf8", at + 1, end);
    if (text.startsWith("!--")) {
      const over = bytes.indexOf("-->", at);
      if (over < 0) throw new MeshTrouble("short");
      at = bytes.indexOf(LESS, over + 3);
      continue;
    }
    if (text.startsWith("/")) {
      const closed = open.pop();
      if (closed === undefined || closed === root || closed.name !== text.slice(1).trim())
        throw new MeshTrouble("not");
      if (closed.inside.length === 0) closed.to = at;
    } else if (!text.startsWith("?") && !text.startsWith("!")) {
      const name = /^[\w:.-]+/.exec(text)?.[0];
      if (name === undefined) throw new MeshTrouble("not");
      const said = new Map<string, string>();
      for (const [, key = "", one, other] of text.matchAll(
        /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
      ))
        said.set(key, unescaped(one ?? other ?? ""));
      const tag: Tag = { name, said, inside: [], from: end + 1, to: end + 1 };
      const parent = open.at(-1);
      if (parent?.inside.length === 0) parent.to = at;
      parent?.inside.push(tag);
      if (name === "AppendedData") {
        tag.to = bytes.length;
        return root;
      }
      if (!text.endsWith("/")) open.push(tag);
    }
    at = bytes.indexOf(LESS, end + 1);
  }
  if (open.length > 1) throw new MeshTrouble("short");
  return root;
}

const inside = (tag: Tag | undefined, name: string): Tag | undefined =>
  tag?.inside.find((one) => one.name === name);
const listOf = (text: string | undefined): number[] => (text ?? "").trim().split(/\s+/).map(Number);

const PACKERS: Readonly<Record<string, (packed: Uint8Array, size: number) => Uint8Array>> = {
  vtkZLibDataCompressor: (packed, size) => {
    try {
      return inflateSync(packed, { maxOutputLength: Math.max(1, size) });
    } catch {
      throw new MeshTrouble("not");
    }
  },
  vtkLZ4DataCompressor: openLz4,
};

export function readVtkXml(bytes: Uint8Array): Mesh {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const file = inside(tagsOf(buffer), "VTKFile");
  if (file === undefined) throw new MeshTrouble("not");
  const type = file.said.get("type") ?? "";
  const little = file.said.get("byte_order") !== "BigEndian";
  const wide = file.said.get("header_type") === "UInt64" ? "u8" : "u4";
  const packer = file.said.get("compressor") ?? "";
  const unpack = packer === "" ? undefined : PACKERS[packer];
  if (packer !== "" && unpack === undefined) throw new MeshTrouble("kind", packer);
  const appended = inside(file, "AppendedData");
  const after = appended === undefined ? -1 : buffer.indexOf("_", appended.from) + 1;
  const afterIs64 = appended?.said.get("encoding") === "base64";

  /** The bytes of one array, which begin at `at`: how many they are goes before them. */
  const blockAt = (at: number, is64: boolean): Uint8Array => {
    const head = SIZE[wide];
    /** `count` bytes from this place of the file, as they are or written there in base 64. */
    const take = (start: number, count: number): Uint8Array => {
      if (!is64) {
        if (count < 0 || start + count > buffer.length) throw new MeshTrouble("short");
        return buffer.subarray(start, start + count);
      }
      const signs = Math.ceil(count / 3) * 4;
      if (start + signs > buffer.length) throw new MeshTrouble("short");
      const out = Buffer.from(buffer.toString("latin1", start, start + signs), "base64");
      if (out.length < count) throw new MeshTrouble("short");
      return out.subarray(0, count);
    };
    const sizes = (start: number, count: number) =>
      numbersAt(take(start, count * head), 0, count, wide, little);
    if (unpack === undefined) {
      const [size = 0] = sizes(at, 1);
      return is64 ? take(at, head + size).subarray(head) : take(at + head, size);
    }
    const [blocks = 0] = sizes(at, 1);
    if (blocks === 0) return new Uint8Array(0);
    counted(blocks);
    const [, each = 0, last = 0, ...packed] = sizes(at, 3 + blocks);
    const headed = (3 + blocks) * head;
    let from = is64 ? at + Math.ceil(headed / 3) * 4 : at + headed;
    const total = packed.reduce((sum, size) => sum + size, 0);
    const body = take(from, total);
    from = 0;
    const full = last === 0 ? blocks : blocks - 1;
    const opened = full * each + last;
    if (opened > MOST_BYTES) throw new MeshTrouble("large");
    const out = new Uint8Array(opened);
    let to = 0;
    packed.forEach((size, block) => {
      const open = unpack(body.subarray(from, from + size), block < full ? each : last);
      out.set(open, to);
      to += open.length;
      from += size;
    });
    return out;
  };

  const numbersOf = (tag: Tag | undefined): Numbers => {
    if (tag === undefined) return new Float64Array(0);
    const kind = kindNamed(tag.said.get("type") ?? "");
    const format = tag.said.get("format") ?? "ascii";
    if (format === "ascii") {
      const words = new Words(bytes, tag.from, tag.to);
      const values: number[] = [];
      for (let word = words.next(); word !== undefined; word = words.next())
        values.push(Number(word));
      return kind === "f4" ? Float32Array.from(values) : Float64Array.from(values);
    }
    let block: Uint8Array;
    if (format === "appended") {
      if (after <= 0) throw new MeshTrouble("short");
      block = blockAt(after + Number(tag.said.get("offset")), afterIs64);
    } else {
      let from = tag.from;
      while (from < tag.to && (buffer[from] ?? 0) <= 32) from++;
      if (from === tag.to) return new Float64Array(0);
      block = blockAt(from, true);
    }
    return numbersAt(block, 0, Math.floor(block.length / SIZE[kind]), kind, little);
  };
  const named = (tag: Tag | undefined, name: string): Tag | undefined =>
    tag?.inside.find((one) => one.said.get("Name") === name);

  /** Cells by their nodes and where those of each end. */
  const listed = (tag: Tag | undefined): Pick<Cells, "offsets" | "nodes"> => {
    const ends = places(numbersOf(named(tag, "offsets")));
    const offsets = new Uint32Array(ends.length + 1);
    offsets.set(ends, 1);
    return { offsets, nodes: places(numbersOf(named(tag, "connectivity"))) };
  };

  const pieceOf = (piece: Tag, whole: Tag): Mesh => {
    const fields = (["PointData", "CellData"] as const).flatMap((name) =>
      (inside(piece, name)?.inside ?? []).flatMap((tag): Field[] => {
        // Texts are not drawn.
        if (tag.said.get("type") === "String") return [];
        return [
          {
            name: tag.said.get("Name") ?? "",
            on: name === "PointData" ? "points" : "cells",
            components: Number(tag.said.get("NumberOfComponents") ?? 1) || 1,
            values: numbersOf(tag),
          },
        ];
      }),
    );
    const points = () => numbersOf(inside(piece, "Points")?.inside[0]);
    const extent = listOf(piece.said.get("Extent"));
    const first = [extent[0] ?? 0, extent[2] ?? 0, extent[4] ?? 0];
    const dimensions = [0, 1, 2].map(
      (axis) => (extent[axis * 2 + 1] ?? 0) - (first[axis] ?? 0) + 1,
    );
    switch (type) {
      case "UnstructuredGrid": {
        const tag = inside(piece, "Cells");
        const types = Uint8Array.from(numbersOf(named(tag, "types")));
        const faces = types.includes(POLYHEDRON) ? facesOf(tag, types) : undefined;
        return {
          points: points(),
          cells: { types, ...listed(tag), ...(faces && { faces }) },
          fields,
        };
      }
      case "PolyData":
        return {
          points: points(),
          cells: joinCells(
            (
              [
                ["Verts", VERTEX],
                ["Lines", LINE],
                ["Polys", POLYGON],
                ["Strips", STRIP],
              ] as const
            ).map(([name, kind]) => {
              const list = listed(inside(piece, name));
              return {
                cells: { ...list, types: new Uint8Array(list.offsets.length - 1).fill(kind) },
                from: 0,
              };
            }),
          ),
          fields,
        };
      case "StructuredGrid":
        return { points: points(), cells: gridCells(dimensions), fields };
      case "RectilinearGrid": {
        const [x, y, z] = (inside(piece, "Coordinates")?.inside ?? []).map(numbersOf);
        if (x === undefined || y === undefined || z === undefined) throw new MeshTrouble("short");
        return { points: crossedPoints(x, y, z), cells: gridCells(dimensions), fields };
      }
      case "ImageData": {
        const [origin, spacing] = [whole.said.get("Origin"), whole.said.get("Spacing")].map(listOf);
        const turn = whole.said.has("Direction") ? listOf(whole.said.get("Direction")) : undefined;
        return {
          points: gridPoints(dimensions, first, origin ?? [], spacing ?? [], turn),
          cells: gridCells(dimensions),
          fields,
        };
      }
      default:
        throw new MeshTrouble("kind", type);
    }
  };

  /** The faces of the cells with any number of them, as the format says it before its version 2.3, and since. */
  const facesOf = (tag: Tag | undefined, types: Uint8Array): NonNullable<Cells["faces"]> => {
    const offsets = new Uint32Array(types.length + 1);
    const runs = new Growing();
    const old = named(tag, "faces");
    if (old !== undefined) {
      const all = places(numbersOf(old));
      const ends = numbersOf(named(tag, "faceoffsets"));
      let at = 0;
      for (let cell = 0; cell < types.length; cell++) {
        const end = ends[cell] ?? -1;
        // Before the faces goes how many they are.
        if (end > at) {
          if (end > all.length) throw new MeshTrouble("not");
          for (let i = at + 1; i < end; i++) runs.push(all[i] ?? 0);
          at = end;
        }
        offsets[cell + 1] = runs.length;
      }
      return { offsets, runs: runs.done() };
    }
    const [nodes, nodeEnds, faces, faceEnds] = [
      "face_connectivity",
      "face_offsets",
      "polyhedron_to_faces",
      "polyhedron_offsets",
    ].map((name) => places(numbersOf(named(tag, name))));
    if (
      nodes === undefined ||
      nodeEnds === undefined ||
      faces === undefined ||
      faceEnds === undefined
    )
      throw new MeshTrouble("short");
    for (let cell = 0; cell < types.length; cell++) {
      for (let i = cell === 0 ? 0 : (faceEnds[cell - 1] ?? 0); i < (faceEnds[cell] ?? 0); i++) {
        const face = faces[i] ?? 0;
        const from = face === 0 ? 0 : (nodeEnds[face - 1] ?? 0);
        const end = nodeEnds[face] ?? 0;
        if (end > nodes.length || end < from) throw new MeshTrouble("not");
        runs.push(end - from);
        for (let k = from; k < end; k++) runs.push(nodes[k] ?? 0);
      }
      offsets[cell + 1] = runs.length;
    }
    return { offsets, runs: runs.done() };
  };

  const whole = inside(file, type);
  const pieces = whole?.inside.filter(({ name }) => name === "Piece") ?? [];
  if (whole === undefined || pieces.length === 0) throw new MeshTrouble("kind", type);
  return joinMeshes(pieces.map((piece) => pieceOf(piece, whole)));
}
