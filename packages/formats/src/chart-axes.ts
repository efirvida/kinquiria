/**
 * The axes of a chart from the words printed in the PDF around it (ADR-0082 decision 3): a proposal that a person looks at. Nothing
 * is proposed for an axis whose numbers do not agree with each other.
 */
import {
  type ChartAxis,
  type ChartScale,
  chartNumber,
  type KnownValue,
  type Place,
  readAxis,
} from "./chart-data.js";
import type { Pixels } from "./chart-find.js";
import { findTick } from "./chart-tick.js";

/** A word of the page, by its box on the picture. */
export interface PrintedWord {
  readonly text: string;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  /** It is read from the bottom up: the name of a vertical axis. */
  readonly upright?: boolean;
}
interface PrintedNumber extends PrintedWord {
  readonly value: string;
  /** Where its raised part begins. */
  readonly over?: number;
}

const across = (word: PrintedWord) => (word.left + word.right) / 2;
const down = (word: PrintedWord) => (word.top + word.bottom) / 2;
const tall = (word: PrintedWord) => word.bottom - word.top;

/** The numbers among the words; a 10 with a small number raised beside it is one of them. */
function numbersOf(words: readonly PrintedWord[]): PrintedNumber[] {
  const lying = words.filter((word) => !word.upright && word.text.trim() !== "");
  const used = new Set<PrintedWord>();
  const found: PrintedNumber[] = [];
  for (const base of lying) {
    if (!/^10$/.test(base.text.trim())) continue;
    const raised = lying.find(
      (word) =>
        /^[-−–+]?\d{1,2}$/.test(word.text.trim()) &&
        word !== base &&
        word.left >= base.right - tall(base) * 0.3 &&
        word.left - base.right < tall(base) * 0.5 &&
        down(word) < down(base) - tall(base) * 0.1 &&
        down(word) > base.top - tall(base) * 0.7 &&
        tall(word) <= tall(base) * 0.95,
    );
    if (!raised) continue;
    used.add(base).add(raised);
    found.push({
      text: base.text,
      left: base.left,
      right: raised.right,
      top: base.top,
      bottom: base.bottom,
      over: raised.top,
      value: `10^${raised.text.trim().replace(/[−–]/g, "-")}`,
    });
  }
  for (const word of lying)
    if (!used.has(word) && chartNumber(word.text) !== undefined)
      found.push({ ...word, value: word.text.trim() });
  return found;
}

/** Those that share a line: each goes with the group whose first is near enough. */
function lines(
  numbers: readonly PrintedNumber[],
  place: (number: PrintedNumber) => number,
): PrintedNumber[][] {
  const groups: PrintedNumber[][] = [];
  for (const number of [...numbers].sort((a, b) => place(a) - place(b))) {
    const group = groups.find(
      ([first]) =>
        first !== undefined && Math.abs(place(first) - place(number)) <= tall(first) * 0.45,
    );
    if (group) group.push(number);
    else groups.push([number]);
  }
  return groups;
}

/** How far the numbers of an axis may lie, in parts of its length, from where their scale puts them. */
const AGREE = 0.015;

function scaleOf(
  group: readonly PrintedNumber[],
  direction: 0 | 1,
): { scale: ChartScale; ends: [PrintedNumber, PrintedNumber] } | undefined {
  const place = direction === 0 ? across : down;
  const sorted = [...group].sort((a, b) => place(a) - place(b));
  const [first, last] = [sorted[0], sorted.at(-1)];
  if (!first || !last || sorted.length < 2) return undefined;
  const values = sorted.map((one) => chartNumber(one.value) ?? 0);
  const step = Math.sign((values[1] ?? 0) - (values[0] ?? 0));
  // Ticks go up or down along the whole axis; numbers that do not are of something else.
  if (
    step === 0 ||
    values.some((value, i) => i > 0 && Math.sign(value - (values[i - 1] ?? 0)) !== step)
  )
    return undefined;
  const length = place(last) - place(first);
  const known = sorted.map((one): { at: Place; value: string } => ({
    at: [across(one), down(one)],
    value: one.value,
  }));
  const residual = (scale: ChartScale) => {
    const read = readAxis({ label: "", scale, known }, direction);
    return typeof read === "string" ? Number.POSITIVE_INFINITY : read.residual / length;
  };
  if (sorted.length === 2)
    // Two numbers agree with any scale: only powers of ten say which.
    return {
      scale: known.every(({ value }) => value.startsWith("10^")) ? "log10" : "linear",
      ends: [first, last],
    };
  const [straight, log] = [residual("linear"), residual("log10")];
  const best: ChartScale = log < straight ? "log10" : "linear";
  return Math.min(log, straight) <= AGREE ? { scale: best, ends: [first, last] } : undefined;
}

const joined = (words: readonly PrintedWord[]): string =>
  words
    .map((word) => word.text.trim())
    .filter((text) => text !== "")
    .join(" ")
    .replace(/\s+([),.\]])/g, "$1")
    .replace(/([([])\s+/g, "$1")
    .slice(0, 80);

/** How far the middle of a printed number can be from its mark, in parts of its height, when the mark is not seen. */
const LOOSE = 0.3;

/**
 * The axes that the printed numbers tell, each with its first and its last number; an axis that they do not tell is left out.
 * A number stands near its place and not on it, so with the picture each is put on the mark of the axis beside it.
 */
export function proposeAxes(
  words: readonly PrintedWord[],
  pixels?: Pixels,
): { x?: ChartAxis; y?: ChartAxis } {
  const numbers = numbersOf(words);
  const best = (
    groups: PrintedNumber[][],
    direction: 0 | 1,
    order: (group: PrintedNumber[]) => number,
  ) =>
    groups
      .flatMap((group) => {
        const scale = scaleOf(group, direction);
        return scale ? [{ group, ...scale }] : [];
      })
      .sort(
        (a, b) =>
          Math.min(3, b.group.length) - Math.min(3, a.group.length) ||
          order(a.group) - order(b.group),
      )[0];
  const row = best(lines(numbers, down), 0, (group) => -down(group[0] as PrintedNumber));
  const taken = new Set(row?.group);
  const free = numbers.filter((number) => !taken.has(number));
  const leftmost = (group: PrintedNumber[]) => group[0]?.left ?? 0;
  // Numbers beside a vertical axis end on one line, or begin on one, or have their middles on one.
  const column = best(
    [(n: PrintedNumber) => n.right, across, (n: PrintedNumber) => n.left].flatMap((edge) =>
      lines(free, edge),
    ),
    1,
    leftmost,
  );
  /** The place of a number: the mark beside it, or its own middle at the edge that faces the axis. */
  const placed = (number: PrintedNumber, direction: 0 | 1): KnownValue => {
    const size = tall(number);
    const edge = direction === 0 ? (number.over ?? number.top) : number.right;
    const middle = direction === 0 ? across(number) : down(number);
    const tick = pixels && findTick(pixels, direction, middle, edge, size);
    const beyond = direction === 0 ? edge - size * 0.5 : edge + size * 0.5;
    return {
      at: tick ? tick.at : direction === 0 ? [middle, beyond] : [beyond, middle],
      value: number.value,
      spread: tick ? tick.spread : size * LOOSE,
    };
  };
  const result: { x?: ChartAxis; y?: ChartAxis } = {};
  if (row) {
    const [base] = row.ends;
    const under = words
      .filter(
        (word) =>
          !word.upright && word.top > base.bottom - tall(base) * 0.2 && word.text.trim() !== "",
      )
      .sort((a, b) => a.top - b.top);
    const line = under.filter(
      (word) => Math.abs(down(word) - down(under[0] ?? word)) < tall(base) * 0.6,
    );
    result.x = {
      label: joined(line.sort((a, b) => a.left - b.left)),
      scale: row.scale,
      known: row.ends.map((number) => placed(number, 0)),
    };
  }
  if (column) {
    const left = Math.min(...column.group.map((number) => number.left));
    const beside = words
      .filter((word) => word.upright && word.right <= left + 2)
      .sort((a, b) => b.bottom - a.bottom);
    result.y = {
      label: joined(beside),
      scale: column.scale,
      // From the bottom up, as an axis is read.
      known: column.ends.toReversed().map((number) => placed(number, 1)),
    };
  }
  return result;
}
