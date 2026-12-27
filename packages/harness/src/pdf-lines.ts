/** The lines of a column of a page, from its runs of text: for the reader of a library and for the pages that are checked. */
import { raised } from "@kinquiria/library";
import type { PlacedText } from "./pdf-columns.js";

/** The runs down the page, those of one height together. */
export function inLines<T extends PlacedText>(runs: readonly T[]): T[][] {
  const lines: T[][] = [];
  for (const run of [...runs].sort((p, q) => q.baseline - p.baseline || p.x - q.x)) {
    const line = lines.at(-1);
    const head = line?.[0];
    if (
      line !== undefined &&
      head !== undefined &&
      Math.abs(head.baseline - run.baseline) <= 0.5 * Math.min(head.size, run.size)
    )
      line.push(run);
    else lines.push([run]);
  }
  return lines;
}

/** Of the size that most of the line has. */
const mainSize = (runs: readonly PlacedText[]): number => {
  const chars = new Map<number, number>();
  for (const { size, str } of runs) chars.set(size, (chars.get(size) ?? 0) + str.trim().length);
  return [...chars].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0;
};
/** Smaller than this beside its line, a run is above or below it, not in it. */
const SMALL = 0.85;

/**
 * The small runs that stand over or under a line go into it: their own baseline made a line of them. `split`: also an
 * exponent that comes in pieces, "−" and "2", of which only the first is beside a letter or a number of the line.
 */
export function withScripts<T extends PlacedText>(lines: readonly T[][], split = false): T[][] {
  const taken = new Set<T>();
  const found = lines.map((line) => [...line]);
  const baseline = (line: readonly T[], size: number) =>
    line.find((run) => run.size === size)?.baseline ?? 0;
  lines.forEach((small, at) => {
    const size = mainSize(small);
    for (const near of [at + 1, at - 1]) {
      const line = lines[near];
      if (line === undefined) continue;
      const main = mainSize(line);
      if (size >= SMALL * main) continue;
      const over = baseline(small, size) - baseline(line, main);
      if (over > 0.75 * main || over < -0.5 * main) continue;
      let last: T | undefined;
      for (const run of split ? [...small].sort((p, q) => p.x - q.x) : small) {
        if (taken.has(run)) continue;
        const free = line.every(
          (one) =>
            one.size < SMALL * main ||
            Math.min(one.x + one.width, run.x + run.width) - Math.max(one.x, run.x) <
              0.3 * run.width,
        );
        const beside = line.some((one) => {
          const gap = run.x - (one.x + one.width);
          return one.size >= SMALL * main && gap > -0.3 * main && gap < 0.6 * main;
        });
        const goesOn =
          split && last !== undefined && run.x - (last.x + last.width) < 0.3 * run.size;
        if (!free || !(beside || goesOn)) continue;
        last = run;
        found[near]?.push(run);
        found[at] = (found[at] ?? []).filter((one) => one !== run);
        taken.add(run);
      }
    }
  });
  return found.filter((line) => line.length > 0);
}

/**
 * A line as text. `scripts`: what is raised after a number or a letter is written as an exponent ("10^−12", "0.002^a"), or a
 * mark over a value would be read as one more figure of it.
 */
export function written<T extends PlacedText>(
  line: readonly T[],
  scripts: boolean,
): { readonly text: string; readonly main: number; readonly level: number } {
  const main = mainSize(line);
  const level = line.find((run) => run.size === main)?.baseline ?? line[0]?.baseline ?? 0;
  const isRaised = (run: T | undefined) =>
    scripts && run !== undefined && run.size < SMALL * main && run.baseline - level > 0.15 * main;
  const across = [...line].sort((p, q) => p.x - q.x);
  let text = "";
  let end: number | undefined;
  across.forEach((run, at) => {
    const gap = end === undefined ? 0 : run.x - end;
    end = run.x + run.width;
    if (isRaised(run)) {
      // One exponent may come in several runs, "−" and "12": it is written with the first of them.
      if (isRaised(across[at - 1])) return;
      let whole = run.str;
      for (let next = at + 1; isRaised(across[next]); next++) whole += across[next]?.str;
      text += text === "" || /\s$/.test(text) || gap > 0.4 * main ? whole : raised(whole) || whole;
      return;
    }
    const after = isRaised(across[at - 1]) && /^[\p{L}\p{N}]/u.test(run.str);
    if (
      (gap > 0.15 * run.size || after) &&
      at > 0 &&
      !text.endsWith(" ") &&
      !run.str.startsWith(" ")
    )
      text += " ";
    text += run.str;
  });
  return { text, main, level };
}
