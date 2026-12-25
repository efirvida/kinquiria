/**
 * Where the words of a printed page are in the LaTeX they were made from (ADR-0086 decision 11). The page and the source are
 * never the same text: citations, linked values and formulas print as something else, and words are cut at the end of a line.
 * So they are compared word by word with what is around them, and a few that differ do not matter. Two places that fit as well
 * are none: nothing is guessed. No I/O.
 */
import { type Names, partsOf } from "./latex-reading.js";

/** Words of a page, with the words before and after them there. */
export interface Passage {
  readonly words: readonly string[];
  readonly before: readonly string[];
  readonly after: readonly string[];
}
export interface PassagePlace {
  /** Which of the texts. */
  readonly text: number;
  readonly from: number;
  readonly to: number;
}
interface Word {
  readonly from: number;
  readonly to: number;
}
interface Source {
  readonly keys: Int32Array;
  readonly words: readonly Word[];
}

/** What of the page's surroundings is compared, and how much of a long passage at each end. */
const AROUND = 12;
const LONG = 30;
const SAME = 3;
const OTHER = -1;
/** A passage of this many words can do without its surroundings. */
const OWN = 4;
/** The fewest words that have to be the same for a place to be told. */
const LEAST = 3;

/** A word as it is compared: its letters and digits, without accents, ligatures or case. */
const plain = (word: string): string =>
  word
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

function wordsOf(text: string, names: Names): (Word & { readonly key: string })[] {
  const words: (Word & { key: string })[] = [];
  for (const { pieces } of partsOf(text, names)) {
    let held = "";
    let from: number | undefined;
    let to = 0;
    const flush = () => {
      const key = plain(held);
      if (key !== "" && from !== undefined) words.push({ from, to, key });
      held = "";
      from = undefined;
    };
    for (const piece of pieces) {
      const asWritten = piece.look === undefined && piece.show.length === piece.to - piece.from;
      for (let i = 0; i < piece.show.length; i++) {
        const char = piece.show[i] as string;
        if (/\s/.test(char)) {
          flush();
          continue;
        }
        held += char;
        // The full stop after a word is not of the words that were marked.
        if (asWritten && !/[\p{L}\p{N}]/u.test(char)) continue;
        from ??= asWritten ? piece.from + i : piece.from;
        to = asWritten ? piece.from + i + 1 : piece.to;
      }
    }
    flush();
  }
  return words;
}

/** The best stretch of `source` for `asked`: for each word asked, the word it is, or -1; no `at` when two fit as well. */
function align(source: Source, asked: Int32Array): { score: number; at?: Int32Array } {
  const { keys } = source;
  const [rows, width] = [keys.length, asked.length + 1];
  const scores = new Int16Array((rows + 1) * width);
  const best = new Int16Array(rows + 1);
  let [top, topRow, topColumn] = [0, 0, 0];
  for (let row = 1; row <= rows; row++) {
    const [here, above] = [row * width, (row - 1) * width];
    const key = keys[row - 1];
    for (let column = 1; column < width; column++) {
      const step = key === asked[column - 1] ? SAME : OTHER;
      const score = Math.max(
        0,
        (scores[above + column - 1] as number) + step,
        (scores[above + column] as number) + OTHER,
        (scores[here + column - 1] as number) + OTHER,
      );
      scores[here + column] = score;
      if (score > (best[row] as number)) best[row] = score;
      if (score > top) [top, topRow, topColumn] = [score, row, column];
    }
  }
  if (top === 0) return { score: 0 };
  const at = new Int32Array(asked.length).fill(-1);
  let [row, column] = [topRow, topColumn];
  while (row > 0 && column > 0 && (scores[row * width + column] as number) > 0) {
    const score = scores[row * width + column] as number;
    const same = keys[row - 1] === asked[column - 1];
    const across = scores[(row - 1) * width + column - 1] as number;
    if (score === across + (same ? SAME : OTHER)) {
      if (same) at[column - 1] = row - 1;
      row--;
      column--;
    } else if (score === (scores[(row - 1) * width + column] as number) + OTHER) row--;
    else column--;
  }
  // The end of the same stretch scores nearly as much as its best: only what is away from it is another place.
  for (let other = 1; other <= rows; other++)
    if ((other < row || other > topRow + asked.length) && (best[other] as number) >= top)
      return { score: top };
  return { score: top, at };
}

/** Finds passages of the printed pages in the `texts` they were made from; the texts are read once. */
export function passagesIn(
  texts: readonly string[],
  names?: Names,
): (passage: Passage) => PassagePlace | undefined {
  const numbers = new Map<string, number>();
  const sources = texts.map((text): Source => {
    const words = wordsOf(text, names ?? { value: () => undefined, source: () => undefined });
    const keys = Int32Array.from(words, ({ key }) => {
      const known = numbers.get(key);
      if (known !== undefined) return known;
      numbers.set(key, numbers.size);
      return numbers.size - 1;
    });
    return { keys, words };
  });

  /** The one text where `asked` fits best, and for each word asked, the word it is there. */
  function fit(asked: readonly string[]): { text: number; at: Int32Array } | undefined {
    const wanted = Int32Array.from(asked, (word) => numbers.get(word) ?? -2);
    const [first, second] = sources
      .map((source, text) => ({ text, ...align(source, wanted) }))
      .sort((a, b) => b.score - a.score);
    if (first?.at === undefined || first.score === second?.score) return undefined;
    const matched = first.at.filter((index) => index >= 0).length;
    return matched < Math.min(LEAST, asked.length) ? undefined : { text: first.text, at: first.at };
  }

  /** Where `words` are: the text, and its first and last word. */
  function find(before: readonly string[], words: readonly string[], after: readonly string[]) {
    const keep = (all: readonly string[]) => all.map(plain).filter((word) => word !== "");
    const [head, body, tail] = [
      keep(before).slice(-AROUND),
      keep(words),
      keep(after).slice(0, AROUND),
    ];
    if (body.length === 0) return undefined;
    const around = fit([...head, ...body, ...tail]);
    if (around !== undefined) {
      const { text, at } = around;
      const inside = [...at.subarray(head.length, head.length + body.length)];
      const same = inside.filter((index) => index >= 0);
      const [left, right] = [at[head.length - 1] ?? -1, at[head.length + body.length] ?? -1];
      const [from, to] = [same[0], same.at(-1)];
      const spare = body.length - same.length + 1;
      // The words next to the passage say where it begins and ends when its own print as something else.
      if (from !== undefined && to !== undefined && same.length * 2 >= body.length)
        return {
          text,
          from: inside[0] === -1 && left >= 0 && from - left - 1 <= spare ? left + 1 : from,
          to: inside.at(-1) === -1 && right >= 0 && right - to - 1 <= spare ? right - 1 : to,
        };
      if (left >= 0 && right - left >= 2 && right - left - 1 <= body.length + 1)
        return { text, from: left + 1, to: right - 1 };
    }
    // What is around it on the page can be of another place: a note of the foot, a figure.
    const alone = body.length >= OWN ? fit(body) : undefined;
    const same = [...(alone?.at ?? [])].filter((index) => index >= 0);
    return alone === undefined || same.length < 0.75 * body.length
      ? undefined
      : { text: alone.text, from: same[0] as number, to: same.at(-1) as number };
  }

  return ({ words, before, after }) => {
    let place: ReturnType<typeof find>;
    if (words.length <= LONG) place = find(before, words, after);
    else {
      const first = find(before, words.slice(0, AROUND), words.slice(AROUND, 2 * AROUND));
      const last = find(words.slice(-2 * AROUND, -AROUND), words.slice(-AROUND), after);
      if (first === undefined || last === undefined || first.text !== last.text) return undefined;
      if (last.to < first.from || last.to - first.from > 2 * words.length) return undefined;
      place = { ...first, to: last.to };
    }
    if (place === undefined) return undefined;
    const { words: known } = sources[place.text] as Source;
    return {
      text: place.text,
      from: (known[place.from] as Word).from,
      to: (known[place.to] as Word).to,
    };
  };
}
