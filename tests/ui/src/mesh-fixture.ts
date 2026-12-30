/** The meshes that files-media.html draws: a specimen with numbers on its points, and a clamp with none. */

/** data/specimen.vtu: a plate of 24 by 10 by 3 boxes that is raised in the middle, with two stresses and a displacement. */
export function specimen(): string {
  const [nx, ny, nz] = [25, 11, 4];
  const points: number[] = [];
  const peel: number[] = [];
  const shear: number[] = [];
  const moved: number[] = [];
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const [x, y] = [i / (nx - 1), j / (ny - 1)];
        const raised = Math.exp(-((x - 0.5) ** 2) * 28);
        points.push(x * 120, y * 25, k * 2 + raised * 8);
        peel.push(38 * raised * (0.7 + 0.3 * y));
        shear.push(12 * (x - 0.5));
        moved.push(0, 0, raised);
      }
  const nodes: number[] = [];
  for (let k = 0; k + 1 < nz; k++)
    for (let j = 0; j + 1 < ny; j++)
      for (let i = 0; i + 1 < nx; i++) {
        const at = i + nx * (j + ny * k);
        for (const from of [at, at + nx * ny]) nodes.push(from, from + 1, from + nx + 1, from + nx);
      }
  const cells = nodes.length / 8;
  const array = (name: string, type: string, values: readonly number[], components = 1) =>
    `<DataArray type="${type}" Name="${name}" NumberOfComponents="${components}" format="ascii">${values.map((one) => Number(one.toFixed(4))).join(" ")}</DataArray>`;
  return `<?xml version="1.0"?>
<VTKFile type="UnstructuredGrid" version="0.1" byte_order="LittleEndian"><UnstructuredGrid>
<Piece NumberOfPoints="${points.length / 3}" NumberOfCells="${cells}">
<PointData>${array("Peel stress, MPa", "Float32", peel)}${array("Shear stress, MPa", "Float32", shear)}${array("U", "Float32", moved, 3)}</PointData>
<Points>${array("Points", "Float32", points, 3)}</Points>
<Cells>${array("connectivity", "Int32", nodes)}${array("offsets", "Int32", Array.from({ length: cells }, (_, i) => (i + 1) * 8))}${array("types", "UInt8", Array.from({ length: cells }, () => 12))}</Cells>
</Piece></UnstructuredGrid></VTKFile>
`;
}

/** data/clamp.stl: a box of twelve triangles, as bytes. */
export function clamp(): Buffer {
  const corner = (at: number) => [at & 1 ? 120 : 0, at & 2 ? 40 : 0, at & 4 ? 32 : 0];
  const faces = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  const triangles = faces.flatMap(([a = 0, b = 0, c = 0, d = 0]) => [[a, b, c], [a, c, d]]);
  const bytes = Buffer.alloc(84 + triangles.length * 50);
  bytes.writeUInt32LE(triangles.length, 80);
  triangles.forEach((triangle, i) =>
    triangle.flatMap(corner).forEach((value, k) => bytes.writeFloatLE(value, 84 + i * 50 + 12 + k * 4)),
  );
  return bytes;
}
