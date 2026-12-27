/**
 * A number of a table as it is printed in the text (ADR-0084 decision 7): what counts as one, and how it is written with fewer
 * decimals. It works on the characters of the cell, never on a floating-point number, so that `2.675` with two decimals is `2.68`
 * and a digit nobody wrote is never printed. Browser-safe: the window that offers the decimals and the server that writes the
 * value share it.
 */
const NUMBER = /^([+\-−]?)(\d*)(?:\.(\d*))?(?:([eE])([+-]?)(\d+))?$/;

const partsOf = (text: string) => {
  const found = NUMBER.exec(text.trim());
  if (found === null) return undefined;
  const [, sign = "", whole = "", fraction = "", mark = "", way = "", power = ""] = found;
  return whole === "" && fraction === "" ? undefined : { sign, whole, fraction, mark, way, power };
};

export const isTableNumber = (cell: string): boolean => partsOf(cell) !== undefined;

/** A number as people read it: a negative one begins with a minus and not with a hyphen. */
export const shownNumber = (cell: string): string => cell.replace(/^-(?=[\d.])/, "−");

/** How many decimals a number is written with; those before the power, when it has one. */
export const decimalsOf = (cell: string): number => partsOf(cell)?.fraction.length ?? 0;

/** The number with `decimals` decimals, halves away from zero. Never with more than it has: a digit is not made up. */
export function withDecimals(cell: string, decimals: number): string {
  const number = partsOf(cell);
  if (number === undefined || decimals >= number.fraction.length) return cell.trim();
  const dropped = BigInt(number.fraction.length - decimals);
  const unit = 10n ** dropped;
  let digits = (BigInt(`${number.whole}${number.fraction}`) + unit / 2n) / unit;
  let power = number.power;
  let { way } = number;
  // 9.96e5 with one decimal is 1.0e6: one digit stays before the point.
  if (number.mark !== "" && number.whole.length === 1 && digits >= 10n ** BigInt(decimals + 1)) {
    digits /= 10n;
    const next = Number(`${way}${power}`) + 1;
    way = next < 0 ? "-" : way === "-" ? "+" : way;
    power = String(Math.abs(next)).padStart(power.length, "0");
  }
  const written = digits.toString().padStart(decimals + 1, "0");
  const whole = written.slice(0, written.length - decimals);
  const sign = digits === 0n ? "" : number.sign;
  return `${sign}${whole}${decimals === 0 ? "" : `.${written.slice(-decimals)}`}${
    number.mark === "" ? "" : `${number.mark}${way}${power}`
  }`;
}
