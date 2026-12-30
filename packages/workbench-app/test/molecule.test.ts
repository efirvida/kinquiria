import assert from "node:assert/strict";
import { test } from "node:test";
import {
  colouringsOf,
  colourOf,
  facing,
  firstLook,
  looksOf,
  structureOf,
} from "../src/renderer/viewers/molecule/structure.ts";

const atom = (atom: string, resn: string, resi: number, chain = "A", more = {}) => ({
  atom,
  elem: atom.slice(0, 1),
  resn,
  resi,
  chain,
  ...more,
});
const protein = [
  atom("N", "ALA", 1, "A", { b: 10 }),
  atom("CA", "ALA", 1, "A", { b: 20 }),
  atom("N", "LEU", 2),
  atom("CA", "LEU", 2),
  atom("N", "ALA", 1, "B"),
  atom("CA", "ALA", 1, "B"),
];

test("a protein is known by its residues, and a calcium or water is not one of them", () => {
  const all = structureOf([
    ...protein,
    atom("CA", "CA", 9, "A", { elem: "Ca" }),
    atom("O", "HOH", 10, "A", { b: 90 }),
    atom("H", "ALA", 1),
  ]);
  assert.deepEqual(all.chains, ["A", "B"]);
  assert.equal(all.residues, 3);
  assert.equal(all.waters, 1);
  assert.equal(all.hydrogens, 1);
  // The water is not drawn at first, so it does not stretch the colours.
  assert.deepEqual(all.b, { min: 10, max: 20 });
  assert.equal(firstLook(all), "cartoon");
  assert.equal(all.along(protein[3]!), 1);
});

test("a small molecule has no chain to be coloured by, nor a cartoon", () => {
  const ring = structureOf([
    { elem: "C", x: 0, y: 0, z: 0 },
    { elem: "O", x: 1, y: 0, z: 0 },
  ]);
  assert.equal(firstLook(ring), "balls");
  assert.ok(!looksOf(ring).includes("cartoon"));
  assert.deepEqual(colouringsOf(ring), ["element"]);
});

test("where the atoms are seen, only the carbons say the chain", () => {
  const all = structureOf(protein);
  const [nitrogen, carbon] = protein;
  assert.equal(colourOf(nitrogen!, "chain", all, false), undefined);
  assert.equal(colourOf({ ...carbon!, elem: "C" }, "chain", all, false), 0x0072b2);
  assert.equal(colourOf(nitrogen!, "chain", all, true), 0x0072b2);
  assert.notEqual(colourOf(protein[4]!, "chain", all, true), 0x0072b2);
  assert.equal(colourOf(nitrogen!, "b", all, true), 0x440154);
  assert.equal(colourOf(carbon!, "b", all, true), 0xfde725);
});

test("a long one is seen across the page, wherever it points in its file", () => {
  for (const [side, up] of [
    [
      [0, 0, 1],
      [0, 1, 0],
    ],
    [
      [0, 1, 0],
      [1, 0, 0],
    ],
    [
      [1, 0, 0],
      [0, 0, 1],
    ],
    [
      [-0.6, 0.8, 0],
      [0, 0, 1],
    ],
  ] as const) {
    const atoms = [-3, -2, -1, 0, 1, 2, 3].flatMap((far) =>
      [-1, 1].map((wide) => ({
        x: far * side[0] + wide * up[0] + 5,
        y: far * side[1] + wide * up[1],
        z: far * side[2] + wide * up[2],
      })),
    );
    const [x, y, z, w] = facing(atoms);
    assert.ok(Math.abs(Math.hypot(x, y, z, w) - 1) < 1e-6);
    const turned = ([a, b, c]: readonly [number, number, number]) => {
      const [p, q, r] = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)];
      return [a + w * p + y * r - z * q, b + w * q + z * p - x * r, c + w * r + x * q - y * p];
    };
    assert.ok(Math.abs(Math.abs(turned(side)[0]!) - 1) < 1e-6, String(turned(side)));
    assert.ok(Math.abs(Math.abs(turned(up)[1]!) - 1) < 1e-6);
  }
});
