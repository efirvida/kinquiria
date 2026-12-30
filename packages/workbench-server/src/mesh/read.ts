/** The mesh of a file, by the kind that its name and its first bytes say. */
import { type Mesh, MeshTrouble, sound } from "./model.js";
import { readObj } from "./read-obj.js";
import { readPly } from "./read-ply.js";
import { readStl } from "./read-stl.js";
import { readVtk } from "./read-vtk.js";
import { readVtkXml } from "./read-vtk-xml.js";

export function readMesh(name: string, bytes: Uint8Array): Mesh {
  const ending = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  switch (ending) {
    case "stl":
      return sound(readStl(bytes));
    case "obj":
      return sound(readObj(bytes));
    case "ply":
      return sound(readPly(bytes));
    case "vtk":
      return sound(readVtk(bytes));
    case "vtu":
    case "vtp":
    case "vts":
    case "vtr":
    case "vti":
      return sound(readVtkXml(bytes));
    default:
      throw new MeshTrouble("kind", ending);
  }
}
