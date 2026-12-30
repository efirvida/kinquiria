import type { AtomSpec, AtomStyleSpec, GLModel, GLShape, GLViewer } from "3dmol";
import { createViewer } from "3dmol/build/3Dmol.es6-min.js";
import { colourOf as named } from "../shared/colour-of";
import { type Colouring, colourOf, isHydrogen, type Look, type Structure } from "./structure";

/** The drawing of the molecules of a file, by 3Dmol.js: it reads their formats too. */

/** How each ending is read. */
const READ_AS: Readonly<Record<string, string>> = {
  ent: "pdb",
  mcif: "cif",
  mmcif: "cif",
  mol: "sdf",
};

export interface Seen {
  /** Which of the models of the file. */
  readonly model: number;
  readonly structure: Structure;
  readonly look: Look;
  readonly by: Colouring;
  readonly hydrogens: boolean;
  readonly water: boolean;
  readonly cell: boolean;
}
/** The box that a crystal repeats: its sides, in ångströms, and its angles. */
export interface Cell {
  readonly sides: readonly [number, number, number];
  readonly angles: readonly [number, number, number];
}
export type Drawing = ReturnType<typeof drawingIn>;

const toHex = (parts: readonly number[]): number =>
  parts.reduce((all, part) => all * 256 + Math.round(part * 255), 0);

/** Throws when there are no graphics to draw in 3D. */
export function drawingIn(
  place: HTMLElement,
  told: { over(atom: AtomSpec | undefined): void; pressed(atom: AtomSpec): void },
) {
  const viewer: GLViewer = createViewer(place, {
    backgroundAlpha: 0,
    hoverDuration: 60,
    autoDestroy: false,
  });
  let models: GLModel[] = [];
  let marks: GLShape[] = [];
  let boxed: GLModel | undefined;
  const behind = (white = false) =>
    viewer.setBackgroundColor(white ? 0xffffff : toHex(named("--sunken", place)), 0);
  behind();
  // Several things change at once, and one drawing of all of them is enough.
  let asked = 0;
  const paint = () => {
    asked ||= requestAnimationFrame(() => {
      asked = 0;
      viewer.render();
    });
  };

  return {
    /** The atoms of each model of the file, none when it has none. */
    read(text: string, extension: string): AtomSpec[][] {
      viewer.clear();
      boxed = undefined;
      marks = [];
      models = viewer
        .addModels(text, READ_AS[extension] ?? extension, {
          multimodel: true,
          keepH: true,
          // Of a crystal its file says only the atoms that are not repeated: the rest of its cell comes from the symmetry.
          ...(/^\s*_atom_site[_.]fract_x/im.test(text) &&
            !/^\s*_atom_site\.Cartn_x/im.test(text) && {
              doAssembly: true,
              duplicateAssemblyAtoms: true,
              wrapAtoms: true,
            }),
        })
        .filter((model) => model.selectedAtoms({}).length > 0);
      return models.map((model) => model.selectedAtoms({}));
    },
    cellOf(model: number): Cell | undefined {
      const cryst = models[model]?.getCrystData() as Record<string, number> | null | undefined;
      if (cryst === null || cryst === undefined) return undefined;
      const [a = 0, b = 0, c = 0] = [cryst.a, cryst.b, cryst.c];
      // One ångström on each side is how a file with no crystal says so.
      if (!(a > 1 && b > 1 && c > 1)) return undefined;
      const { alpha = 90, beta = 90, gamma = 90 } = cryst;
      return { sides: [a, b, c], angles: [alpha, beta, gamma] };
    },
    draw({ model: which, structure, look, by, hydrogens, water, cell }: Seen): void {
      const model = models[which];
      if (model === undefined) return;
      for (const one of models) one.setStyle({}, {});
      const colour = (whole: boolean) => ({
        ...(by !== "element" && {
          colorfunc: (atom: AtomSpec) => colourOf(atom, by, structure, whole) ?? atom.color,
        }),
      });
      const atoms: Record<Exclude<Look, "cartoon">, AtomStyleSpec> = {
        sticks: { stick: { radius: 0.18, ...colour(false) } },
        balls: {
          stick: { radius: 0.12, ...colour(false) },
          sphere: { scale: 0.24, ...colour(false) },
        },
        spheres: { sphere: colour(false) },
        lines: { line: colour(false) },
      };
      const shown = (atom: AtomSpec) =>
        (hydrogens || !isHydrogen(atom)) && (water || !structure.isWater(atom));
      const put = (style: AtomStyleSpec, which: (atom: AtomSpec) => boolean) =>
        model.setStyle({ predicate: (atom: AtomSpec) => shown(atom) && which(atom) }, style);
      const alone = (atom: AtomSpec) => (atom.bonds?.length ?? 0) === 0;
      if (look === "cartoon") {
        put({ cartoon: colour(true) }, (atom) => structure.inChain(atom));
        put(atoms.balls, (atom) => !structure.inChain(atom));
      } else {
        put(atoms[look], () => true);
        // One with no bonds would not be seen.
        if (look === "sticks" || look === "lines") put(atoms.balls, alone);
      }
      model.setHoverable({}, true, told.over, () => told.over(undefined));
      model.setClickable({}, true, told.pressed);
      if (boxed !== undefined) viewer.removeUnitCell(boxed);
      boxed = cell ? model : undefined;
      if (boxed !== undefined)
        viewer.addUnitCell(boxed, {
          box: { color: toHex(named("--muted", place)) },
          alabel: "a",
          blabel: "b",
          clabel: "c",
          astyle: { color: "red", radius: 0.05, midpos: -1 },
          bstyle: { color: "green", radius: 0.05, midpos: -1 },
          cstyle: { color: "blue", radius: 0.05, midpos: -1 },
        });
      paint();
    },
    /** The atoms that were pressed. */
    mark(atoms: readonly AtomSpec[]): void {
      for (const mark of marks) viewer.removeShape(mark);
      const color = toHex(named("--primary", place));
      marks = atoms.map(({ x = 0, y = 0, z = 0 }) =>
        viewer.addSphere({ center: { x, y, z }, radius: 0.6, color, opacity: 0.55 }),
      );
      paint();
    },
    /** All of it, from the side it is turned to; `turned` turns it first. */
    fit(model: number, turned?: readonly number[]): void {
      const one = models[model];
      if (turned !== undefined) viewer.setView([...viewer.getView().slice(0, 4), ...turned]);
      if (one !== undefined) viewer.zoomTo({ model: one });
      // The corners of a cell are farther than its atoms.
      if (one !== undefined && one === boxed) viewer.zoom(0.75);
      paint();
    },
    view: (): unknown[] => viewer.getView(),
    seeAs(view: unknown[]): void {
      viewer.setView(view);
      paint();
    },
    turn: (right: number, down: number): void => {
      if (right !== 0) viewer.rotate(right, "vy");
      if (down !== 0) viewer.rotate(down, "vx");
    },
    move: (right: number, down: number): void => void viewer.translate(right, down),
    near: (times: number): void => void viewer.zoom(times),
    recolour(): void {
      behind();
      paint();
    },
    /** What is seen, to be kept as a picture on white. */
    onPaper(use: (canvas: HTMLCanvasElement) => string): string {
      behind(true);
      viewer.render();
      const made = use(viewer.getCanvas());
      behind();
      viewer.render();
      return made;
    },
    end(): void {
      cancelAnimationFrame(asked);
      viewer.destroy();
    },
  };
}
