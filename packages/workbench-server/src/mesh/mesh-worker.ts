/** The thread of `mesh.ts`: it keeps the last mesh it read, and answers one question after the other. */
import { readFileSync } from "node:fs";
import { parentPort } from "node:worker_threads";
import type { MeshAnswer, MeshAsk, MeshFacts } from "./mesh.js";
import { type Field, type Mesh, MeshTrouble } from "./model.js";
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

interface Open {
  readonly of: string;
  readonly mesh: Mesh;
  readonly middle: readonly number[];
  readonly surface: Shape;
  readonly facts: MeshFacts;
}
let open: Open | undefined;

const text = (values: Float32Array | Uint32Array | Uint8Array): string =>
  Buffer.from(values.buffer, values.byteOffset, values.byteLength).toString("base64");
const drawn = (shape: Shape) => ({
  positions: text(shape.positions),
  triangles: text(shape.triangles),
  edges: text(shape.edges),
  lines: text(shape.lines),
});

function opened({ file, of }: MeshAsk): Open {
  if (open?.of === of) return open;
  // The one before goes first: two large ones may not fit.
  open = undefined;
  const mesh = readMesh(file, readFileSync(file));
  const { low, high } = boxOf(mesh);
  const middle = middleOf({ low, high });
  const whole = surfaceOf(mesh, middle);
  const surface = thinned(whole);
  const facts: MeshFacts = {
    points: mesh.points.length / 3,
    cells: mesh.cells.types.length,
    low,
    high,
    solid: hasSolid(mesh),
    less: surface !== whole,
    fields: mesh.fields.map(({ name, on, components }) => ({ name, on, components })),
  };
  open = { of, mesh, middle, surface, facts };
  return open;
}

function fieldOf({ fields }: Mesh, { name, on, component }: NonNullable<MeshAsk["field"]>): Field {
  const field = fields.find((one) => one.name === name && one.on === on);
  if (field === undefined || (component !== undefined && component >= field.components))
    throw new MeshTrouble("empty");
  return field;
}

function answer(ask: MeshAsk): MeshAnswer {
  const { mesh, middle, surface, facts } = opened(ask);
  if (ask.what === "open") return { facts, shape: drawn(surface) };
  const field = ask.field === undefined ? undefined : fieldOf(mesh, ask.field);
  const component = ask.field?.component;
  if (ask.what === "cut") {
    const cut = thinned(cutOf(mesh, middle, ask.axis ?? 0, ask.at ?? 0));
    return {
      shape: drawn(cut),
      ...(field !== undefined && { values: text(valuesOn(cut, field, component)) }),
    };
  }
  if (field === undefined) throw new MeshTrouble("empty");
  const range = rangeOf(field, component);
  return {
    values: text(valuesOn(surface, field, component)),
    ...(range !== undefined && { range }),
  };
}

parentPort?.on("message", (ask: MeshAsk) => {
  let said: MeshAnswer;
  try {
    said = answer(ask);
  } catch (error) {
    said =
      error instanceof MeshTrouble
        ? { trouble: error.why, what: error.what }
        : // What does not fit in the memory of this computer is too large for it.
          error instanceof RangeError
          ? { trouble: "large", what: "" }
          : { trouble: "not", what: "" };
  }
  parentPort?.postMessage({ id: ask.id, answer: said });
});
