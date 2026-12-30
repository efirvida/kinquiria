/** OBJ: points, and the faces and lines over them. Its materials and pictures are not drawn. */
import { type Cells, Growing, LINE, type Mesh, MeshTrouble, POLYGON } from "./model.js";
import { Words } from "./words.js";

export function readObj(bytes: Uint8Array): Mesh {
  const words = new Words(bytes);
  const points: number[] = [];
  const types: number[] = [];
  const offsets = new Growing();
  const nodes = new Growing();
  offsets.push(0);
  while (words.at < words.end) {
    let line = words.line();
    while (line.endsWith("\\") && words.at < words.end)
      line = `${line.slice(0, -1)} ${words.line()}`;
    const [what, ...rest] = line.trim().split(/\s+/);
    if (what === "v") {
      const place = rest.slice(0, 3).map(Number);
      if (place.length < 3 || place.some(Number.isNaN)) throw new MeshTrouble("not");
      points.push(...place);
    } else if (what === "f" || what === "l") {
      for (const word of rest) {
        const index = Number.parseInt(word, 10);
        // A number below zero counts back from the last point that was said.
        const node = index < 0 ? points.length / 3 + index : index - 1;
        if (!(node >= 0)) throw new MeshTrouble("not");
        nodes.push(node);
      }
      types.push(what === "f" ? POLYGON : LINE);
      offsets.push(nodes.length);
    }
  }
  const cells: Cells = {
    types: Uint8Array.from(types),
    offsets: offsets.done(),
    nodes: nodes.done(),
  };
  return { points: Float64Array.from(points), cells, fields: [] };
}
