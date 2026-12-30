/** The numbers of a tile packed by the way of Rice, as the FITS Standard 4.0 writes it (10.4.1). */
import { FitsTrouble } from "./source.js";

/** For numbers of 1, 2 and 4 bytes: the bits that say how a block is written, the one that says "as they are", and their bits. */
const WAYS = { 1: [3, 6, 8], 2: [4, 14, 16], 4: [5, 25, 32] } as const;

export function unrice(
  bytes: Uint8Array,
  count: number,
  block: number,
  size: 1 | 2 | 4,
): Int32Array {
  const [wayBits, asIs, whole] = WAYS[size];
  const numbers = new Int32Array(count);
  let at = 0;
  let held = 0;
  let have = 0;
  const next = (): number => {
    if (at >= bytes.length) throw new FitsTrouble("short");
    return bytes[at++] as number;
  };
  /** The next bits, 25 at most in one go. */
  const few = (bits: number): number => {
    while (have < bits) {
      held = (held << 8) | next();
      have += 8;
    }
    have -= bits;
    const value = held >>> have;
    held &= (1 << have) - 1;
    return value;
  };
  const take = (bits: number): number =>
    bits <= 16 ? few(bits) : ((few(bits - 16) << 16) | few(16)) >>> 0;
  // Each number is the one before it and a difference; it goes round as the numbers of its size do.
  const fold =
    size === 1
      ? (value: number) => value & 0xff
      : size === 2
        ? (value: number) => (value << 16) >> 16
        : (value: number) => value | 0;
  let last = fold(take(whole));
  for (let from = 0; from < count; from += block) {
    const until = Math.min(count, from + block);
    const way = few(wayBits) - 1;
    if (way < 0) {
      numbers.fill(last, from, until);
      continue;
    }
    for (let n = from; n < until; n++) {
      let difference: number;
      if (way === asIs) difference = take(whole);
      else {
        let zeros = 0;
        while (held === 0) {
          zeros += have;
          held = next();
          have = 8;
        }
        const lead = Math.clz32(held) - (32 - have);
        zeros += lead;
        have -= lead + 1;
        held &= (1 << have) - 1;
        difference = ((zeros << way) | (way === 0 ? 0 : take(way))) >>> 0;
      }
      last = fold(last + (difference & 1 ? ~(difference >>> 1) : difference >>> 1));
      numbers[n] = last;
    }
  }
  return numbers;
}
