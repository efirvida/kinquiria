/** The numbers of a binary file, in its own order of bytes. */
import { endianness } from "node:os";
import { MeshTrouble, type Numbers } from "./model.js";

type Kind = "i1" | "u1" | "i2" | "u2" | "i4" | "u4" | "i8" | "u8" | "f4" | "f8";
export const SIZE: Readonly<Record<Kind, number>> = {
  i1: 1,
  u1: 1,
  i2: 2,
  u2: 2,
  i4: 4,
  u4: 4,
  i8: 8,
  u8: 8,
  f4: 4,
  f8: 8,
};
const ARRAYS = {
  i1: Int8Array,
  u1: Uint8Array,
  i2: Int16Array,
  u2: Uint16Array,
  i4: Int32Array,
  u4: Uint32Array,
  f4: Float32Array,
  f8: Float64Array,
} as const;
const NATIVE_LITTLE = endianness() === "LE";

/** The names that VTK and PLY give to the kinds of numbers. */
const NAMES: Readonly<Record<string, Kind>> = {
  char: "i1",
  int8: "i1",
  signed_char: "i1",
  uchar: "u1",
  uint8: "u1",
  unsigned_char: "u1",
  short: "i2",
  int16: "i2",
  ushort: "u2",
  uint16: "u2",
  unsigned_short: "u2",
  int: "i4",
  int32: "i4",
  uint: "u4",
  uint32: "u4",
  unsigned_int: "u4",
  long: "i8",
  int64: "i8",
  vtktypeint64: "i8",
  vtkidtype: "i4",
  ulong: "u8",
  uint64: "u8",
  unsigned_long: "u8",
  vtktypeuint64: "u8",
  float: "f4",
  float32: "f4",
  double: "f8",
  float64: "f8",
};
export function kindNamed(name: string): Kind {
  const kind = NAMES[name.toLowerCase()];
  if (kind === undefined) throw new MeshTrouble("kind", name);
  return kind;
}
export type { Kind };

/** `count` numbers of the bytes from `at`. Those of 8 bytes that are whole come as decimals, exact up to 2^53. */
export function numbersAt(
  bytes: Uint8Array,
  at: number,
  count: number,
  kind: Kind,
  little: boolean,
): Numbers {
  const size = SIZE[kind];
  if (count < 0 || at + count * size > bytes.length) throw new MeshTrouble("short");
  // A copy of its own: the numbers begin at an even place, and a piece of a file may begin at any.
  const own = new Uint8Array(count * size);
  own.set(bytes.subarray(at, at + own.length));
  if (size > 1 && little !== NATIVE_LITTLE) {
    const buffer = Buffer.from(own.buffer, own.byteOffset, own.byteLength);
    if (size === 2) buffer.swap16();
    else if (size === 4) buffer.swap32();
    else buffer.swap64();
  }
  if (kind === "i8" || kind === "u8") {
    const halves = new Uint32Array(own.buffer);
    const signed = new Int32Array(own.buffer);
    const [low, high] = NATIVE_LITTLE ? [0, 1] : [1, 0];
    const values = new Float64Array(count);
    for (let i = 0; i < count; i++)
      values[i] =
        ((kind === "i8" ? signed : halves)[i * 2 + high] ?? 0) * 4294967296 +
        (halves[i * 2 + low] ?? 0);
    return values;
  }
  return new ARRAYS[kind](own.buffer, 0, count);
}

/** Whole numbers that name points or places in a list. */
export const places = (values: Numbers): Uint32Array =>
  values instanceof Uint32Array ? values : Uint32Array.from(values);
