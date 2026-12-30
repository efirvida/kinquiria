import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { METHODS } from "../methods.js";
import { validate } from "../schema.js";
import { createMeshService, MESH_MAX_BYTES } from "./mesh.js";
import { evenCells, type Mesh, MeshTrouble, QUAD, TRIANGLE } from "./model.js";
import { readMesh } from "./read.js";
import {
  boxOf,
  cutOf,
  hasSolid,
  middleOf,
  rangeOf,
  type Shape,
  surfaceOf,
  thinned,
  valuesOn,
} from "./surface.js";

/**
 * Meshes written by VTK 9.7 itself, one for each way of writing numbers and each kind of cell, and in `truth.json` what
 * VTK says of them: its points and cells, the area of its outside, that of a cut, and the ranges of two fields.
 */
const FIXTURES = fileURLToPath(new URL("../../src/fixtures/mesh/", import.meta.url));
interface Known {
  readonly area: number;
  readonly points?: number;
  readonly cells?: number;
  readonly at?: number;
  readonly cut?: number;
  readonly peel?: readonly [number, number];
  readonly u?: number;
}
const TRUTH = JSON.parse(readFileSync(join(FIXTURES, "truth.json"), "utf8")) as Record<
  string,
  Known
>;

const near = (value: number | undefined, expected: number | undefined, what: string) =>
  assert.ok(
    Math.abs((value ?? Number.NaN) - (expected ?? Number.NaN)) <=
      1e-4 * Math.max(1, Math.abs(expected ?? 0)),
    `${what}: ${value}, and not ${expected}`,
  );
function area({ positions, triangles }: Shape): number {
  let sum = 0;
  for (let i = 0; i < triangles.length; i += 3) {
    const at = (k: number, axis: number) => positions[(triangles[i + k] ?? 0) * 3 + axis] ?? 0;
    const side = (k: number) =>
      [0, 1, 2].map((axis) => at(k, axis) - at(0, axis)) as [number, number, number];
    const [a, b] = [side(1), side(2)];
    sum +=
      Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) /
      2;
  }
  return sum;
}

for (const [name, known] of Object.entries(TRUTH))
  test(`${name} is what VTK says it is`, () => {
    const mesh = readMesh(name, readFileSync(join(FIXTURES, name)));
    const middle = middleOf(boxOf(mesh));
    near(area(surfaceOf(mesh, middle)), known.area, "outside");
    if (known.points === undefined) return;
    assert.equal(mesh.points.length / 3, known.points);
    assert.equal(mesh.cells.types.length, known.cells);
    const field = (wanted: string) => {
      const found = mesh.fields.find((one) => one.name === wanted);
      assert.ok(found, `it has ${wanted}: ${mesh.fields.map((one) => one.name)}`);
      return found;
    };
    const peel = rangeOf(field("Peel stress"));
    near(peel?.min, known.peel?.[0], "least");
    near(peel?.max, known.peel?.[1], "greatest");
    near(rangeOf(field("U"))?.max, known.u, "size of the vector");
    assert.equal(field("part").on, "cells");
    if (hasSolid(mesh)) near(area(cutOf(mesh, middle, 0, known.at ?? 0)), known.cut, "cut");
  });

const why = (trouble: string) => (error: unknown) =>
  error instanceof MeshTrouble && error.why === trouble;

test("a file that is cut, or is not what its name says, is said and never drawn by halves", () => {
  for (const name of Object.keys(TRUTH)) {
    const bytes = readFileSync(join(FIXTURES, name));
    if (name.endsWith(".obj")) continue;
    assert.throws(
      () => readMesh(name, bytes.subarray(0, Math.floor(bytes.length * 0.6))),
      MeshTrouble,
      name,
    );
    assert.throws(() => readMesh(name, Buffer.from("not a mesh at all\n")), MeshTrouble, name);
  }
  assert.throws(() => readMesh("a.obj", Buffer.from("v 0 0 0\nf 1 2 3\n")), why("not"));
  assert.throws(() => readMesh("a.obj", Buffer.from("# nothing\n")), why("empty"));
  assert.throws(
    () =>
      readMesh(
        "a.vtk",
        Buffer.from(
          "# vtk DataFile Version 3.0\nt\nASCII\nDATASET POLYDATA\nPOINTS 900000000 float\n",
        ),
      ),
    why("large"),
  );
  assert.throws(
    () =>
      readMesh(
        "a.vtu",
        Buffer.from(
          '<VTKFile type="UnstructuredGrid" compressor="vtkLZMADataCompressor"></VTKFile>',
        ),
      ),
    (error) => error instanceof MeshTrouble && error.what === "vtkLZMADataCompressor",
  );
});

test("an STL written as text, of two parts with names of any words, begins as some of bytes do", () => {
  const facet =
    "facet normal 0 0 1\n outer loop\n vertex 0 0 0\n vertex 1 0 0\n vertex 0 1e0 0\n endloop\nendfacet\n";
  const text = `solid the vertex of a blade\n${facet}endsolid the vertex of a blade\nsolid\n${facet}endsolid\n`;
  const mesh = readMesh("a.stl", Buffer.from(text));
  assert.equal(mesh.cells.types.length, 2);
  near(area(surfaceOf(mesh, [0, 0, 0])), 1, "outside");
  assert.throws(() => readMesh("a.stl", Buffer.from(text.slice(0, -60))), why("short"));
  // Its size, and not its first word, says that it is of bytes.
  const bytes = Buffer.alloc(134);
  bytes.write("solid by some program");
  bytes.writeUInt32LE(1, 80);
  assert.equal(readMesh("a.stl", bytes).cells.types.length, 1);
});

test("the pieces that several processes wrote are one mesh, with the fields that all have", () => {
  const piece = (x: number, extra: string) =>
    `<Piece NumberOfPoints="3" NumberOfCells="1"><PointData><DataArray type="Float32" Name="p" format="ascii">${x} ${x} ${x}</DataArray>${extra}</PointData>
     <Points><DataArray type="Float32" NumberOfComponents="3" format="ascii">${x} 0 0 ${x + 1} 0 0 ${x} 1 0</DataArray></Points>
     <Cells><DataArray type="Int32" Name="connectivity" format="ascii">0 1 2</DataArray><DataArray type="Int32" Name="offsets" format="ascii">3</DataArray><DataArray type="UInt8" Name="types" format="ascii">5</DataArray></Cells></Piece>`;
  const more = '<DataArray type="Float32" Name="q" format="ascii">1 2 3</DataArray>';
  const mesh = readMesh(
    "a.vtu",
    Buffer.from(
      `<?xml version="1.0"?><!-- a > b --><VTKFile type="UnstructuredGrid"><UnstructuredGrid>${piece(0, more)}${piece(5, "")}</UnstructuredGrid></VTKFile>`,
    ),
  );
  assert.deepEqual([...mesh.cells.nodes], [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(
    mesh.fields.map(({ name }) => name),
    ["p"],
  );
  near(area(surfaceOf(mesh, [0, 0, 0])), 1, "outside");
});

test("a side of a triangle that is no side of a face is not marked; a number of a cell is of all its triangles", () => {
  const mesh: Mesh = {
    points: Float32Array.of(0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0),
    cells: evenCells(QUAD, 4, Uint32Array.of(0, 1, 2, 3)),
    fields: [{ name: "a", on: "cells", components: 2, values: Float32Array.of(3, 4) }],
  };
  const shape = surfaceOf(mesh, [0, 0, 0]);
  assert.deepEqual([...shape.triangles], [0, 1, 2, 0, 2, 3]);
  // The diagonal is the third side of the first and the first of the second.
  assert.deepEqual([...shape.edges], [3, 6]);
  const [field] = mesh.fields;
  assert.ok(field);
  assert.deepEqual([...valuesOn(shape, field)], [5, 5]);
  assert.deepEqual([...valuesOn(shape, field, 1)], [4, 4]);
});

test("a shape of too many triangles keeps its form with fewer, and only the points it uses", () => {
  const n = 120;
  const points = new Float32Array(n * n * 3);
  const nodes: number[] = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      points.set([i / (n - 1), j / (n - 1), 0], (j * n + i) * 3);
      const at = j * n + i;
      if (i + 1 < n && j + 1 < n) nodes.push(at, at + 1, at + n, at + 1, at + n + 1, at + n);
    }
  const mesh: Mesh = { points, cells: evenCells(TRIANGLE, 3, Uint32Array.from(nodes)), fields: [] };
  const whole = surfaceOf(mesh, [0.5, 0.5, 0]);
  assert.equal(thinned(whole), whole);
  const less = thinned(whole, 5000);
  assert.ok(less.triangles.length / 3 <= 5000 && less.triangles.length > 3000);
  assert.equal(less.positions.length / 3, new Set(less.triangles).size);
  assert.equal(less.cells.length, less.triangles.length / 3);
  assert.ok(Math.abs(area(less) - 1) < 0.05);
});

const dir = mkdtempSync(join(tmpdir(), "kq-mesh-"));
cpSync(FIXTURES, dir, { recursive: true });
const service = createMeshService({ projectDir: dir });
after(() => {
  service.close();
  rmSync(dir, { recursive: true, force: true });
});
const floats = (text: string) =>
  new Float32Array(Uint8Array.from(Buffer.from(text, "base64")).buffer);

test("the service gives the shape, a field on it and a cut with that field", async () => {
  const path = "hex-raw-zlib-00.vtu";
  const { facts, shape } = await service.open({ path });
  assert.deepEqual(validate(METHODS["mesh.open"].result, { facts, shape }, "result"), []);
  assert.deepEqual(
    [facts.points, facts.cells, facts.solid, facts.less],
    [TRUTH[path]?.points, TRUTH[path]?.cells, true, false],
  );
  assert.deepEqual(
    facts.fields.map(({ name, components }) => [name, components]),
    [
      ["Peel stress", 1],
      ["U", 3],
      ["part", 1],
    ],
  );
  const peel = { name: "Peel stress", on: "points" } as const;
  const { values, range } = await service.values({ path, field: peel });
  assert.equal(floats(values).length, floats(shape.positions).length / 3);
  near(range?.max, TRUTH[path]?.peel?.[1], "greatest");
  const part = await service.values({ path, field: { name: "part", on: "cells" } });
  assert.equal(floats(part.values).length, Buffer.from(shape.edges, "base64").length);
  const cut = await service.cut({ path, axis: "x", at: TRUTH[path]?.at ?? 0, field: peel });
  assert.deepEqual(validate(METHODS["mesh.cut"].result, cut, "result"), []);
  assert.equal(floats(cut.values ?? "").length, floats(cut.shape.positions).length / 3);
  await assert.rejects(
    service.values({ path, field: { name: "none", on: "points" } }),
    /nothing to draw/,
  );
});

test("the view of a mesh is a picture beside it, and no other file is written over", async () => {
  const png = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
  assert.deepEqual(await service.picture({ path: "rect-0-42.vtk", png }), {
    path: "rect-0-42.png",
  });
  assert.deepEqual(await service.picture({ path: "rect-0-42.vtk", png }), {
    path: "rect-0-42-2.png",
  });
  await assert.rejects(service.picture({ path: "rect-0-42.vtk", png: "bm90" }), /expected a PNG/);
});

test("a file that changed is read again, and one that cannot be drawn says why", async () => {
  writeFileSync(join(dir, "a.obj"), "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n");
  assert.equal((await service.open({ path: "a.obj" })).facts.cells, 1);
  writeFileSync(join(dir, "a.obj"), "v 0 0 0\nv 1 0 0\nv 0 1 0\nv 1 1 0\nf 1 2 3\nf 2 4 3\n");
  assert.equal((await service.open({ path: "a.obj" })).facts.cells, 2);
  writeFileSync(join(dir, "b.stl"), "nothing");
  await assert.rejects(service.open({ path: "b.stl" }), /not what its name says/);
  writeFileSync(join(dir, "c.stl"), "");
  truncateSync(join(dir, "c.stl"), MESH_MAX_BYTES + 1);
  await assert.rejects(service.open({ path: "c.stl" }), /too large/);
  await assert.rejects(service.open({ path: "../b.stl" }), /inside the project/);
  await assert.rejects(service.open({ path: "none.stl" }), /not found/);
});
