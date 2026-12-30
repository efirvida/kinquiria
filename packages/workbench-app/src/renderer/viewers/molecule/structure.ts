import type { AtomSpec } from "3dmol";
import { RAMP } from "../shared/ramp.ts";

/** What is known of the atoms of a file before they are drawn: which are of a chain, which are water, and the colour of each. */

export const LOOKS = ["cartoon", "sticks", "balls", "spheres", "lines"] as const;
export type Look = (typeof LOOKS)[number];
export const COLOURINGS = ["chain", "element", "structure", "along", "b"] as const;
export type Colouring = (typeof COLOURINGS)[number];

export interface Range {
  readonly min: number;
  readonly max: number;
}
export interface Structure {
  readonly atoms: readonly AtomSpec[];
  readonly residues: number;
  readonly chains: readonly string[];
  readonly hydrogens: number;
  readonly waters: number;
  /** Of a protein or a nucleic acid: what a cartoon can be drawn of. */
  inChain(atom: AtomSpec): boolean;
  isWater(atom: AtomSpec): boolean;
  /** Where its residue is in its chain, from 0 to 1. */
  along(atom: AtomSpec): number;
  /** The least and the greatest B factor, when they are not all the same. */
  readonly b?: Range;
}

const WATER = new Set([
  "HOH",
  "WAT",
  "H2O",
  "DOD",
  "SOL",
  "TIP",
  "TIP3",
  "TP3",
  "T3P",
  "TIP4",
  "TP4",
  "T4P",
  "SPC",
]);
const residueOf = ({ chain = "", resi, icode = "" }: AtomSpec): string =>
  `${chain}|${resi}|${icode}`;
const isWater = ({ resn }: AtomSpec): boolean => resn !== undefined && WATER.has(resn);
export const isHydrogen = ({ elem }: AtomSpec): boolean => elem === "H" || elem === "D";

export function structureOf(atoms: readonly AtomSpec[]): Structure {
  const names = new Map<string, Set<string>>();
  for (const atom of atoms) {
    if (atom.resn === undefined || atom.resi === undefined) continue;
    const residue = residueOf(atom);
    const held = names.get(residue);
    if (held === undefined) names.set(residue, new Set([atom.atom ?? ""]));
    else held.add(atom.atom ?? "");
  }
  // What a chain is made of: an amino acid, or a nucleotide. A calcium is called CA too, and it is alone.
  const linked = new Set(
    [...names]
      .filter(
        ([, has]) =>
          (has.has("CA") && (has.has("N") || has.has("C"))) || (has.has("C4'") && has.has("O3'")),
      )
      .map(([residue]) => residue),
  );
  const first = new Map<string, number>();
  const last = new Map<string, number>();
  const order = new Map<string, number>();
  const chains: string[] = [];
  let hydrogens = 0;
  let waters = 0;
  let [min, max] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const atom of atoms) {
    const { chain = "", b } = atom;
    if (isHydrogen(atom)) hydrogens++;
    if (isWater(atom)) {
      waters++;
      continue;
    }
    if (b !== undefined && Number.isFinite(b)) {
      if (b < min) min = b;
      if (b > max) max = b;
    }
    const residue = residueOf(atom);
    if (!linked.has(residue)) continue;
    if (!chains.includes(chain)) chains.push(chain);
    if (order.has(residue)) continue;
    const place = (last.get(chain) ?? -1) + 1;
    order.set(residue, place);
    last.set(chain, place);
    if (!first.has(chain)) first.set(chain, place);
  }
  return {
    atoms,
    residues: linked.size,
    chains,
    hydrogens,
    waters,
    inChain: (atom) => linked.has(residueOf(atom)),
    isWater,
    along: (atom) =>
      (order.get(residueOf(atom)) ?? 0) / Math.max(1, last.get(atom.chain ?? "") ?? 1),
    ...(min < max && { b: { min, max } }),
  };
}

/** Of a protein, the chains; of a small molecule, the elements. */
export const firstLook = ({ residues }: Structure): Look => (residues > 0 ? "cartoon" : "balls");
export const looksOf = ({ residues }: Structure): readonly Look[] =>
  LOOKS.filter((look) => look !== "cartoon" || residues > 0);
export const colouringsOf = ({ residues, b }: Structure): readonly Colouring[] =>
  COLOURINGS.filter((one) =>
    one === "element" ? true : one === "b" ? b !== undefined : residues > 0,
  );

/** Told apart by any eyes (Okabe and Ito), the ones that are near white or black left out. */
const CHAINS = [0x0072b2, 0xe69f00, 0x009e73, 0xcc79a7, 0x56b4e9, 0xd55e00, 0x8c6bb1, 0x7a8b2f];
/** Of helices, strands and the rest, as the programs for proteins have them. */
const HELIX = 0xd6336c;
const STRAND = 0xe8a90c;
const REST = 0x8a94a0;
const LIGHT = 0.5;

const hex = (parts: readonly number[]): number =>
  parts.reduce((all, part) => all * 256 + Math.round(Math.min(1, Math.max(0, part)) * 255), 0);
/** From blue at the start of the chain to red at its end, as the programs for proteins do. */
function rainbow(at: number): number {
  const turn = (240 * (1 - at)) / 60;
  const side = 0.85;
  const middle = side * (1 - Math.abs((turn % 2) - 1));
  const parts =
    turn < 1
      ? [side, middle, 0]
      : turn < 2
        ? [middle, side, 0]
        : turn < 3
          ? [0, side, middle]
          : [0, middle, side];
  return hex(parts.map((part) => part + (1 - side) * LIGHT));
}
function onRamp(at: number): number {
  const place = Math.min(1, Math.max(0, at)) * (RAMP.length - 1);
  const from = Math.min(RAMP.length - 2, Math.floor(place));
  const part = (which: number, shift: number) =>
    Number.parseInt((RAMP[which] ?? RAMP[0]).slice(1 + shift, 3 + shift), 16) / 255;
  return hex(
    [0, 2, 4].map((shift) => {
      const one = part(from, shift);
      return one + (part(from + 1, shift) - one) * (place - from);
    }),
  );
}

/** The colour of an atom, or nothing for the one of its element. `whole`: it stands for its residue, in a cartoon. */
export function colourOf(
  atom: AtomSpec,
  by: Colouring,
  structure: Structure,
  whole: boolean,
): number | undefined {
  if (by === "b") {
    const { b } = structure;
    return b === undefined || atom.b === undefined
      ? undefined
      : onRamp((atom.b - b.min) / (b.max - b.min));
  }
  if (by === "element" || !structure.inChain(atom)) return undefined;
  // Where the atoms are seen, the ones that are not carbon keep the colour that says what they are.
  if (!whole && atom.elem !== "C") return undefined;
  if (by === "chain") {
    const at = structure.chains.indexOf(atom.chain ?? "");
    return CHAINS[Math.max(0, at) % CHAINS.length];
  }
  if (by === "structure") return atom.ss === "h" ? HELIX : atom.ss === "s" ? STRAND : REST;
  return rainbow(structure.along(atom));
}

/** What an atom is, in the words of the file: its name, its residue, and the chain. */
export const saidOf = ({ atom, elem, resn, resi, serial }: AtomSpec): string =>
  resn === undefined || resn === ""
    ? `${elem ?? atom ?? ""} ${(serial ?? 0) + 1}`.trim()
    : [atom ?? elem, `${resn} ${resi ?? ""}`.trim()].filter(Boolean).join(" · ");

/** In ångströms. */
export const farFrom = (one: AtomSpec, other: AtomSpec): number =>
  Math.hypot(
    (one.x ?? 0) - (other.x ?? 0),
    (one.y ?? 0) - (other.y ?? 0),
    (one.z ?? 0) - (other.z ?? 0),
  );

type Axis = readonly [number, number, number];
const unit = ([x, y, z]: Axis): Axis => {
  const size = Math.hypot(x, y, z) || 1;
  return [x / size, y / size, z / size];
};
const cross = ([a, b, c]: Axis, [d, e, f]: Axis): Axis => [
  b * f - c * e,
  c * d - a * f,
  a * e - b * d,
];

/**
 * How it is turned to be seen first, as x, y, z and w: its longest side across the page and its shortest towards the person,
 * so that a long one is not seen from its end nor a flat one from its edge.
 */
export function facing(atoms: readonly AtomSpec[]): readonly [number, number, number, number] {
  const middle = [0, 0, 0];
  const at = atoms.map(({ x = 0, y = 0, z = 0 }) => [x, y, z] as const);
  for (const one of at)
    for (const axis of [0, 1, 2]) middle[axis] = (middle[axis] ?? 0) + (one[axis] ?? 0) / at.length;
  const spread = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (const one of at)
    for (const row of [0, 1, 2])
      for (const column of [0, 1, 2])
        (spread[row] as number[])[column] =
          (spread[row]?.[column] ?? 0) +
          ((one[row] ?? 0) - (middle[row] ?? 0)) * ((one[column] ?? 0) - (middle[column] ?? 0));
  const times = (axis: Axis): Axis =>
    [0, 1, 2].map((row) =>
      axis.reduce((sum, part, column) => sum + part * (spread[row]?.[column] ?? 0), 0),
    ) as unknown as Axis;
  /** The side in which they are most spread, of the ones that are square to `not`. */
  const widest = (from: Axis, not?: Axis): Axis => {
    let now = from;
    for (let turn = 0; turn < 60; turn++) {
      let next = times(now);
      if (not !== undefined) {
        const along = next[0] * not[0] + next[1] * not[1] + next[2] * not[2];
        next = next.map((part, axis) => part - along * (not[axis] ?? 0)) as unknown as Axis;
      }
      // As wide on every side, or a line: any will do.
      if (Math.hypot(...next) < 1e-9) break;
      now = unit(next);
    }
    return now;
  };
  const right = widest(unit([1, 0.31, 0.17]));
  const aside = cross(right, Math.abs(right[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]);
  // From between the two sides that are left: one that is square to the answer would never find it.
  const other = cross(right, aside);
  const up = widest(
    unit([aside[0] + 0.6 * other[0], aside[1] + 0.6 * other[1], aside[2] + 0.6 * other[2]]),
    right,
  );
  const near = cross(right, up);
  // From the rows of a turn to its quaternion, by the largest of its parts.
  const [[a, b, c], [d, e, f], [g, h, i]] = [right, up, near];
  const trace = a + e + i;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    return [(h - f) / s, (c - g) / s, (d - b) / s, s / 4];
  }
  if (a > e && a > i) {
    const s = Math.sqrt(1 + a - e - i) * 2;
    return [s / 4, (b + d) / s, (c + g) / s, (h - f) / s];
  }
  if (e > i) {
    const s = Math.sqrt(1 + e - a - i) * 2;
    return [(b + d) / s, s / 4, (f + h) / s, (c - g) / s];
  }
  const s = Math.sqrt(1 + i - a - e) * 2;
  return [(c + g) / s, (f + h) / s, s / 4, (d - b) / s];
}
