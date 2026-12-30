/** The molecules that files-media.html draws: a protein of two chains, each a helix, and two rings in one file. Both are made up. */

const cell = (value: number | string, width: number): string => String(value).padStart(width);
/** data/adhesin.pdb: helices of 81 residues with the turn and the rise of real ones, a calcium between them and four waters. */
export function adhesin(): string {
  const lines = ["HEADER    CELL ADHESION", "TITLE     A MADE UP ADHESIN"];
  let serial = 0;
  const put = (kind: string, atom: string, residue: string, chain: string, number: number, at: readonly number[], b: number, element: string) =>
    lines.push(
      `${kind.padEnd(6)}${cell(++serial, 5)} ${atom.length < 4 ? ` ${atom.padEnd(3)}` : atom} ${residue.padStart(3)} ${chain}${cell(number, 4)}    ${at.map((one) => cell(one.toFixed(3), 8)).join("")}  1.00${cell(b.toFixed(2), 6)}          ${element.padStart(2)}`,
    );
  // Of each atom of the backbone: how far from the axis, its angle and its height in the residue.
  const parts = [["N", 1.55, -28, -0.9, "N"], ["CA", 2.29, 0, 0, "C"], ["C", 1.66, 27, 1.1, "C"], ["O", 2.05, 22, 2.3, "O"], ["CB", 3.3, -10, -0.4, "C"]] as const;
  for (const [chain, aside] of [["A", 0], ["B", 12]] as const) {
    for (let number = 1; number <= 81; number++)
      for (const [atom, far, angle, height, element] of parts) {
        const turn = ((number * 100 + angle) * Math.PI) / 180;
        put("ATOM", atom, number % 3 === 0 ? "LEU" : "ALA", chain, number, [aside + far * Math.cos(turn), far * Math.sin(turn), number * 1.5 + height], 12 + Math.abs(number - 41) * 0.7, element);
      }
    lines.push("TER");
  }
  put("HETATM", "CA", "CA", "A", 201, [6, 0, 60], 20, "CA");
  for (let number = 1; number <= 4; number++) put("HETATM", "O", "HOH", "A", 300 + number, [6, 6, number * 20], 30, "O");
  return `${[...lines, "END"].join("\n")}\n`;
}

/** data/binders.sdf: benzene, and the same ring with its hydrogens farther. */
export function binders(): string {
  const ring = (name: string, far: number) => {
    const at = (radius: number, place: number) => [radius * Math.cos((place * Math.PI) / 3), radius * Math.sin((place * Math.PI) / 3), 0];
    const atom = (place: readonly number[], element: string) => `${place.map((one) => cell(one.toFixed(4), 10)).join("")} ${element}   0  0  0  0  0  0  0  0  0  0  0  0`;
    const six = [0, 1, 2, 3, 4, 5];
    return [
      name, "  made up", "", " 12 12  0  0  0  0  0  0  0  0999 V2000",
      ...six.map((one) => atom(at(1.39, one), "C")),
      ...six.map((one) => atom(at(far, one), "H")),
      ...six.map((one) => `${cell(one + 1, 3)}${cell(((one + 1) % 6) + 1, 3)}  ${one % 2 === 0 ? 2 : 1}  0`),
      ...six.map((one) => `${cell(one + 1, 3)}${cell(one + 7, 3)}  1  0`),
      "M  END", "$$$$",
    ].join("\n");
  };
  return `${ring("ring", 2.48)}\n${ring("ring, wide", 2.9)}\n`;
}
