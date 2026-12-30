/** STL: triangles and nothing else, as text or as bytes. */
import { evenCells, type Mesh, MeshTrouble, TRIANGLE } from "./model.js";
import { Words } from "./words.js";

const HEAD = 84;
const EACH = 50;

export function readStl(bytes: Uint8Array): Mesh {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Its size says that it is of bytes, and not its first word: many programs begin those with "solid" too.
  const count = bytes.length >= HEAD ? view.getUint32(80, true) : -1;
  const words = new Words(bytes);
  if (count >= 0 && bytes.length === HEAD + count * EACH) return binary(view, count);
  if (words.next()?.toLowerCase() === "solid") return written(words);
  if (count > 0 && bytes.length > HEAD + count * EACH) return binary(view, count);
  throw new MeshTrouble(count > 0 && bytes.length > HEAD ? "short" : "not");
}

const triangles = (points: Float32Array): Mesh => ({
  points,
  cells: evenCells(
    TRIANGLE,
    3,
    Uint32Array.from({ length: points.length / 3 }, (_, at) => at),
  ),
  fields: [],
});

function binary(view: DataView, count: number): Mesh {
  const points = new Float32Array(count * 9);
  for (let i = 0; i < count; i++)
    for (let k = 0; k < 9; k++)
      points[i * 9 + k] = view.getFloat32(HEAD + i * EACH + 12 + k * 4, true);
  return triangles(points);
}

function written(words: Words): Mesh {
  words.line();
  const values: number[] = [];
  for (let word = words.next(); word !== undefined; word = words.next()) {
    // The name of a part may be any words.
    if (/^(end)?solid$/i.test(word)) words.line();
    else if (/^vertex$/i.test(word)) values.push(words.number(), words.number(), words.number());
  }
  if (values.length % 9 !== 0) throw new MeshTrouble("short");
  return triangles(Float32Array.from(values));
}
