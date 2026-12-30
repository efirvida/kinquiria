/** What the viewers of tables of numbers do alike: where a page of one begins, and how a number is written in it. */

/** Where a page of at most `most` begins: past the end, it is the last page. */
export const pageStart = (from: number, most: number, total: number): number =>
  from < total ? from : Math.max(0, total - most);

/** A number with the fewest digits that read back the same: one of 16 or 32 bits is not given the tail of one of 64. */
export function shortest(value: number, bytes: number): string {
  if (bytes >= 8 || !Number.isFinite(value)) return String(value);
  const half = (Math as { f16round?: (x: number) => number }).f16round;
  const [round, most] = bytes <= 2 && half !== undefined ? [half, 5] : [Math.fround, 9];
  for (let digits = 1; digits <= most; digits++) {
    const short = Number(value.toPrecision(digits));
    if (round(short) === round(value)) return String(short);
  }
  return String(value);
}
