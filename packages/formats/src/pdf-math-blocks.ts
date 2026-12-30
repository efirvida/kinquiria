/**
 * What an equation of a PDF has in several lines (ADR-0004): the matrices, the cases and the tall brackets inside it, and the
 * lines of the equation itself. Pure. It only says what stands with what: each cell and each line is read as a formula by
 * itself, so one that is not understood makes the whole be refused, as before.
 */
import type { Atom, PrintedRule } from "./pdf-math.js";

/** Reads a part as one row of signs; it throws when it does not understand it. */
type Read = (atoms: readonly Atom[], rules: readonly PrintedRule[]) => string;

type Shape = "(" | "[" | "{" | "|";
interface Tall {
  readonly shape: Shape;
  readonly side: "left" | "right" | "either";
  readonly parts: readonly Atom[];
  readonly x: number;
  readonly right: number;
  readonly top: number;
  readonly foot: number;
}

/** The pieces that brackets of several lines are made of, in Unicode and in the private places that TeX's files give. */
const PIECE_RANGES: readonly (readonly [number, number, Shape, "left" | "right" | "either"])[] = [
  [0x239b, 0x239d, "(", "left"],
  [0x239e, 0x23a0, "(", "right"],
  [0x23a1, 0x23a3, "[", "left"],
  [0x23a4, 0x23a6, "[", "right"],
  [0x23a7, 0x23a9, "{", "left"],
  [0x23aa, 0x23aa, "{", "either"],
  [0x23ab, 0x23ad, "{", "right"],
  [0xf8eb, 0xf8ed, "(", "left"],
  [0xf8ee, 0xf8f0, "[", "left"],
  [0xf8f1, 0xf8f3, "{", "left"],
  [0xf8f4, 0xf8f4, "{", "either"],
  [0xf8f6, 0xf8f8, "(", "right"],
  [0xf8f9, 0xf8fb, "[", "right"],
  [0xf8fc, 0xf8fe, "{", "right"],
];
const SIDES: Readonly<Record<string, readonly [Shape, "left" | "right" | "either"]>> = {
  "(": ["(", "left"],
  ")": ["(", "right"],
  "[": ["[", "left"],
  "]": ["[", "right"],
  "\\{": ["{", "left"],
  "\\}": ["{", "right"],
  "|": ["|", "either"],
};
const FENCE: Readonly<Record<Shape, readonly [string, string]>> = {
  "(": ["(", ")"],
  "[": ["[", "]"],
  "{": ["\\{", "\\}"],
  "|": ["|", "|"],
};
const MATRIX: Readonly<Record<Shape, string>> = {
  "(": "pmatrix",
  "[": "bmatrix",
  "{": "Bmatrix",
  "|": "vmatrix",
};

/** What a piece of a bracket is of; undefined when the sign is none. */
export const pieceOf = (
  char: string,
): readonly [Shape, "left" | "right" | "either"] | undefined => {
  const code = char.codePointAt(0) ?? 0;
  const found = PIECE_RANGES.find(([from, to]) => code >= from && code <= to);
  return found && [found[2], found[3]];
};

/** How tall each bracket of TeX's extension font is, in parts of the size of the letters, by its place in it. */
export function heightOf(code: number): number | undefined {
  if (code === 0x0c || code === 0x0d) return 0.6;
  if (code < 0x10) return 1.2;
  if (code < 0x12 || (code >= 0x68 && code < 0x70)) return 1.8;
  if (code < 0x20) return 2.4;
  return code < 0x30 ? 3 : undefined;
}

/** The same for a piece of one, by its place: an end, the middle of a brace, or what goes between them. */
export function pieceHeight(code: number | undefined): number {
  if (code === undefined) return 0.6;
  if (code < 0x36 || (code >= 0x3c && code < 0x3e) || code === 0x40 || code === 0x41) return 1.8;
  if (code >= 0x38 && code < 0x3c) return 0.9;
  return code === 0x3e ? 0.3 : 0.6;
}

const topOf = (atom: Atom) => atom.top ?? atom.y - atom.size * 0.7;
const footOf = (atom: Atom) => atom.foot ?? atom.y + atom.size * 0.2;
const middle = (atom: Pick<Atom, "x" | "right">) => (atom.x + atom.right) / 2;
const sizeOf = (atoms: readonly Atom[]) => Math.max(0, ...atoms.map(({ size }) => size));
const barsIn = (atoms: readonly Atom[], rules: readonly PrintedRule[]) => {
  const left = Math.min(...atoms.map(({ x }) => x)) - 2;
  const right = Math.max(...atoms.map((atom) => atom.right)) + 2;
  const top = Math.min(...atoms.map(topOf)) - 2;
  const foot = Math.max(...atoms.map(footOf)) + 2;
  return rules.filter(
    ({ x, y, width }) => x >= left && x + width <= right && y >= top && y <= foot,
  );
};

/** Whether a line is drawn between two rows: the bar of a fraction is as wide as the wider of its parts, and no more. */
export function isBetweenRows({ x, width }: PrintedRule, parts: readonly Atom[]): boolean {
  const air = sizeOf(parts) * 0.3;
  return (
    x < Math.min(...parts.map((atom) => atom.x)) - air &&
    x + width > Math.max(...parts.map((atom) => atom.right)) + air
  );
}

/** The brackets that are taller than a line, each made of one sign or of its pieces. */
function tallOf(atoms: readonly Atom[]): Tall[] {
  const tall: Tall[] = [];
  const open = new Set(atoms.filter(({ piece, tall: one }) => piece !== undefined || one === true));
  for (const atom of [...open].sort((a, b) => a.y - b.y)) {
    if (!open.delete(atom)) continue;
    const [shape, side] = atom.piece ?? SIDES[atom.latex] ?? [];
    if (shape === undefined || side === undefined) continue;
    const parts = [atom];
    let foot = footOf(atom);
    let own = side;
    if (atom.piece !== undefined || shape === "|")
      for (const next of [...open].sort((a, b) => a.y - b.y)) {
        const [other, at] = next.piece ?? SIDES[next.latex] ?? [];
        if (other !== shape || Math.abs(middle(next) - middle(atom)) > atom.size * 0.35) continue;
        if (topOf(next) > foot + atom.size * 0.4) break;
        open.delete(next);
        parts.push(next);
        foot = Math.max(foot, footOf(next));
        if (own === "either" && at !== undefined) own = at;
      }
    tall.push({
      ...{ shape, side: own, parts, foot },
      x: Math.min(...parts.map(({ x }) => x)),
      right: Math.max(...parts.map((part) => part.right)),
      top: topOf(atom),
    });
  }
  return tall;
}

/** The parts of a stretch that something fills, with an empty one wider than `gap` between each two. */
export function stretches<T>(
  all: readonly T[],
  ends: (one: T) => readonly [number, number],
  gap: number,
): T[][] {
  const parts: { end: number; own: T[] }[] = [];
  for (const one of [...all].sort((a, b) => ends(a)[0] - ends(b)[0])) {
    const [from, to] = ends(one);
    const last = parts.at(-1);
    if (last !== undefined && from <= last.end + gap) {
      last.own.push(one);
      last.end = Math.max(last.end, to);
    } else parts.push({ end: to, own: [one] });
  }
  return parts.map(({ own }) => own);
}

/** The signs by the line that they are of, from the top. A fraction and what is over and under it are of one. */
export function bandsOf(atoms: readonly Atom[], rules: readonly PrintedRule[]): Atom[][] {
  const size = sizeOf(atoms);
  const bars = barsIn(atoms, rules);
  const limits = atoms.some(({ role }) => role === "limits");
  if (bars.length === 0 && !limits) {
    const bands = byLine(atoms, bars, size);
    if (bands !== undefined) return bands;
  }
  const held: { readonly atom?: Atom; readonly ends: readonly [number, number] }[] = [
    ...atoms.map((atom) => {
      const air = atom.role === "limits" ? size * 0.35 : 0;
      return { atom, ends: [topOf(atom) - air, footOf(atom) + air] as const };
    }),
    ...bars.map(({ y }) => ({ ends: [y - size * 0.3, y + size * 0.3] as const })),
  ];
  const bands = stretches(held, ({ ends }) => ends, size * 0.08)
    .map((own) => own.flatMap(({ atom }) => atom ?? []))
    .filter((own) => own.length > 0);
  const stood = limits ? undefined : byLine(atoms, bars, size);
  return stood !== undefined && stood.length > bands.length ? stood : bands;
}

/**
 * The signs by the line that they stand on: scripts of one can be as high as those of the next are low. A fraction stands on
 * the line that its bar is over. Nothing when the lines are not well apart.
 */
function byLine(
  atoms: readonly Atom[],
  bars: readonly PrintedRule[],
  size: number,
): Atom[][] | undefined {
  if (atoms.some(({ foot }) => foot !== undefined)) return undefined;
  /** What is next to a bar at one of its sides, and not what is one line further. */
  const beside = (bar: PrintedRule, over: boolean) => {
    const far = ({ y }: Atom) => (over ? bar.y - y : y - bar.y);
    const own = atoms.filter((atom) => {
      const at = middle(atom);
      const inside = at > bar.x - 1 && at < bar.x + bar.width + 1;
      return inside && far(atom) > 0 && far(atom) < size * 1.5;
    });
    const first = [...own].sort((a, b) => far(a) - far(b))[0];
    return (
      first &&
      own.filter((atom) => far(atom) - far(first) < first.size * (atom.role === "root" ? 1.5 : 0.8))
    );
  };
  const held = new Map<Atom, number>();
  for (const bar of [...bars].sort((a, b) => a.width - b.width)) {
    const [over, under] = [beside(bar, true), beside(bar, false)];
    // The widest is the last, and what is in a fraction of a fraction stands where that does.
    if (over && under) for (const atom of [...over, ...under]) held.set(atom, bar.y + size * 0.25);
  }
  const stands = (atom: Atom) => held.get(atom) ?? atom.y;
  const full = atoms.filter((atom) => atom.size > size * 0.85);
  const lines = stretches(full.map(stands), (y) => [y, y], size * 0.3).map(
    (own) => own.reduce((sum, y) => sum + y, 0) / own.length,
  );
  if (lines.length < 2 || lines.some((y, at) => at > 0 && y - (lines[at - 1] ?? 0) < size * 0.9))
    return undefined;
  const bands = lines.map((): Atom[] => []);
  for (const atom of atoms) {
    const y = stands(atom);
    const nearest = lines.reduce(
      (best, line, at) => (Math.abs(line - y) < Math.abs((lines[best] ?? 0) - y) ? at : best),
      0,
    );
    bands[nearest]?.push(atom);
  }
  return bands;
}

/** Three points one over another, or going down, are one sign. */
function withDots(atoms: readonly Atom[]): Atom[] {
  let rest = [...atoms];
  const points = rest.filter(({ latex }) => latex === ".").sort((a, b) => a.y - b.y);
  for (const first of points) {
    if (!rest.includes(first)) continue;
    const after = (from: Atom) =>
      points.find(
        (one) =>
          rest.includes(one) &&
          one.y - from.y > from.size * 0.15 &&
          one.y - from.y < from.size * 0.6 &&
          one.x - from.x > -1 &&
          one.x - from.x < from.size * 0.7,
      );
    const second = after(first);
    const third = second && after(second);
    if (second === undefined || third === undefined) continue;
    rest = rest.filter((one) => ![first, second, third].includes(one));
    const latex = third.x - first.x > first.size * 0.3 ? "\\ddots" : "\\vdots";
    rest.push({ ...first, latex, right: third.right, y: third.y, role: "plain" });
  }
  return rest;
}

/** The cells of what is inside a bracket, or nothing when it is one line. */
function cellsOf(
  atoms: readonly Atom[],
  rules: readonly PrintedRule[],
  read: Read,
): { readonly cells: string[][]; readonly apart: number } | undefined {
  const inside = withDots(atoms);
  const size = sizeOf(inside);
  const bands = bandsOf(inside, rules);
  if (bands.length < 2 || bands.some((band) => sizeOf(band) < size * 0.85)) return undefined;
  // A line that goes on past what is inside is of a fraction, of which a part is higher than the bracket.
  const own = barsIn(inside, rules);
  const [top, foot] = [Math.min(...inside.map(topOf)), Math.max(...inside.map(footOf))];
  const across = ({ x, y, width }: PrintedRule) =>
    y > top && y < foot && inside.some((atom) => middle(atom) > x && middle(atom) < x + width);
  if (rules.some((rule) => across(rule) && !own.includes(rule))) return undefined;
  const columns = stretches(inside, ({ x, right }) => [x, right], size * 0.75);
  const lineOf = (band: readonly Atom[]) => Math.max(...band.map(({ y }) => y));
  return {
    cells: bands.map((band) =>
      columns.map((column) => {
        const own = column.filter((atom) => band.includes(atom));
        return own.length === 0 ? "" : read(own, barsIn(own, rules));
      }),
    ),
    apart: (lineOf(bands[1] ?? []) - lineOf(bands[0] ?? [])) / size,
  };
}

/** The signs with each matrix, or set of cases, in the place of what it is made of; other tall brackets are one sign each. */
export function withBlocks(
  given: readonly Atom[],
  rules: readonly PrintedRule[],
  read: Read,
): { readonly atoms: readonly Atom[]; readonly rules: readonly PrintedRule[] } {
  let atoms = [...given];
  let bars = [...rules];
  let tall = tallOf(atoms);
  const drop = (one: Tall) => {
    tall = tall.filter((other) => other !== one);
  };
  const isSign = (one: Tall, latex: string): Atom => ({
    ...(one.parts[0] as Atom),
    ...{ latex, x: one.x, right: one.right, y: one.top, top: one.top, foot: one.foot },
    ...{ piece: undefined, style: "sign", role: "fence" },
  });
  const settle = (one: Tall, latex: string) => {
    atoms = atoms.filter((atom) => !one.parts.includes(atom));
    atoms.push(isSign(one, latex));
    drop(one);
  };
  const between = (left: Tall, to: number, foot: number) =>
    atoms.filter(
      (atom) =>
        middle(atom) > left.right &&
        middle(atom) < to &&
        (topOf(atom) + footOf(atom)) / 2 > left.top - atom.size * 0.3 &&
        (topOf(atom) + footOf(atom)) / 2 < foot + atom.size * 0.3,
    );
  const put = (left: Tall, right: Tall | undefined, inside: readonly Atom[], latex: string) => {
    const size = sizeOf(inside);
    const own = barsIn(inside, bars);
    bars = bars.filter((bar) => !own.includes(bar));
    atoms = atoms.filter(
      (atom) =>
        !inside.includes(atom) && !left.parts.includes(atom) && !right?.parts.includes(atom),
    );
    const foot = Math.max(left.foot, right?.foot ?? left.foot);
    atoms.push({
      ...{ latex, size, style: "sign", role: "plain", top: left.top, foot },
      x: left.x,
      right: right?.right ?? Math.max(...inside.map((atom) => atom.right)),
      // The middle of a matrix is at the height of the minus sign.
      y: (left.top + foot) / 2 + size * 0.25,
    });
    drop(left);
    if (right !== undefined) drop(right);
  };
  // The innermost first: a bracket whose pair has no other bracket before it.
  for (let more = true; more; ) {
    more = false;
    const sorted = [...tall].sort((a, b) => a.x - b.x);
    for (const [at, right] of sorted.entries()) {
      const left = sorted[at - 1];
      if (left === undefined || right.side === "left" || left.side === "right") continue;
      const near = right.parts[0]?.size ?? 10;
      if (left.shape !== right.shape || Math.abs(left.top - right.top) > near * 0.3) continue;
      const inside = between(left, right.x, left.foot);
      const found = inside.length === 0 ? undefined : cellsOf(inside, bars, read);
      const [opens, closes] = FENCE[left.shape];
      if (found === undefined) {
        settle(left, opens);
        settle(right, closes);
      } else {
        const { cells, apart } = found;
        const binomial =
          left.shape === "(" && cells.length === 2 && cells[0]?.length === 1 && apart > 1.3;
        put(
          ...([left, right, inside] as const),
          binomial
            ? `\\binom{${cells[0]?.[0]}}{${cells[1]?.[0]}}`
            : environment(MATRIX[left.shape], cells),
        );
      }
      more = true;
      break;
    }
  }
  // A brace that nothing closes has the cases of what is before it.
  for (const left of [...tall].sort((a, b) => b.x - a.x)) {
    const inside =
      left.shape === "{" && left.side !== "right"
        ? between(left, Number.POSITIVE_INFINITY, left.foot)
        : [];
    const found = inside.length === 0 ? undefined : cellsOf(inside, bars, read);
    if (found !== undefined && (found.cells[0]?.length ?? 0) <= 2)
      put(left, undefined, inside, environment("cases", found.cells));
    else settle(left, FENCE[left.shape][left.side === "right" ? 1 : 0]);
  }
  return { atoms, rules: bars };
}

const environment = (name: string, rows: readonly (readonly string[])[]) =>
  `\\begin{${name}} ${rows.map((row) => row.join(" & ")).join(" \\\\ ")} \\end{${name}}`;

const COMPARES =
  /^(?:=|<|>|\\(?:le|ge|ll|gg|ne|approx|sim|simeq|cong|equiv|propto|to|in|subset|subseteq|Rightarrow|Leftrightarrow))$/;

/** Where the two sides of a line meet: its first sign that compares, out of any bracket. */
function meets(atoms: readonly Atom[]): Atom | undefined {
  const size = sizeOf(atoms);
  let depth = 0;
  for (const atom of [...atoms].sort((a, b) => a.x - b.x)) {
    if (atom.role === "fence") depth += /^(?:\(|\[|\\\{|\\l)/.test(atom.latex) ? 1 : -1;
    else if (depth <= 0 && atom.size > size * 0.85 && COMPARES.test(atom.latex)) return atom;
  }
  return undefined;
}

/** The lines of an equation, one under another as they are printed; undefined when it is not of several. */
export function alignedOf(
  lines: readonly (readonly Atom[])[],
  rules: readonly PrintedRule[],
  read: Read,
): string | undefined {
  const size = sizeOf(lines.flat());
  if (lines.length < 2 || lines.some((line) => sizeOf(line) < size * 0.85)) return undefined;
  // A line that is of none of them parts one from the next, as that of an addition.
  const signs = lines.flat();
  const [top, foot] = [Math.min(...signs.map(topOf)), Math.max(...signs.map(footOf))];
  const inside = rules.filter(
    ({ x, y, width }) =>
      y > top && y < foot && signs.some((atom) => middle(atom) > x && middle(atom) < x + width),
  );
  if (inside.some((rule) => !lines.some((line) => barsIn(line, [rule]).length > 0)))
    return undefined;
  const place = meets(lines[0] ?? [])?.x;
  const part = (atoms: readonly Atom[]) =>
    atoms.length === 0 ? "" : read(atoms, barsIn(atoms, rules));
  const rows = lines.map((line, at) => {
    const start = Math.min(...line.map(({ x }) => x));
    if (place === undefined) return undefined;
    const own = at === 0 ? place : line.find((atom) => atom === meets(line))?.x;
    if (own !== undefined && Math.abs(own - place) < size * 0.25)
      return [
        part(line.filter((atom) => middle(atom) < own)),
        part(line.filter((atom) => middle(atom) >= own)),
      ].join(" & ");
    if (start < place - size * 0.25) return undefined;
    return ` & ${start > place + size * 0.8 ? "\\quad " : ""}${part(line)}`;
  });
  return rows.every((row) => row !== undefined)
    ? `\\begin{aligned} ${rows.map((row) => row?.trim()).join(" \\\\ ")} \\end{aligned}`
    : `\\begin{gathered} ${lines.map(part).join(" \\\\ ")} \\end{gathered}`;
}
