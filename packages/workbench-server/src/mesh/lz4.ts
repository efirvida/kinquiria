/** One block of LZ4, which VTK may write its numbers with and Node does not open. */
import { MeshTrouble } from "./model.js";

export function openLz4(from: Uint8Array, size: number): Uint8Array {
  const to = new Uint8Array(size);
  let at = 0;
  let put = 0;
  const longer = (length: number): number => {
    let sum = length;
    if (length === 15)
      for (let more = 255; more === 255; ) {
        if (at >= from.length) throw new MeshTrouble("short");
        more = from[at++] ?? 0;
        sum += more;
      }
    return sum;
  };
  while (at < from.length) {
    const token = from[at++] ?? 0;
    const plain = longer(token >> 4);
    if (at + plain > from.length || put + plain > size) throw new MeshTrouble("short");
    to.set(from.subarray(at, at + plain), put);
    at += plain;
    put += plain;
    if (at >= from.length) break;
    const back = (from[at] ?? 0) | ((from[at + 1] ?? 0) << 8);
    at += 2;
    const same = longer(token & 15) + 4;
    if (back === 0 || back > put || put + same > size) throw new MeshTrouble("not");
    // One byte at a time: what is repeated may be what is being written.
    for (let i = 0; i < same; i++, put++) to[put] = to[put - back] ?? 0;
  }
  if (put !== size) throw new MeshTrouble("short");
  return to;
}
