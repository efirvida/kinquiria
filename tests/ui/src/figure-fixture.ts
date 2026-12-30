import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { layoutPath } from "../../../packages/core/dist/index.js";
import { root } from "./fixtures.ts";
import type { LibraryApp } from "./library-app.ts";

/** The figure of figure-panels.html (ADR-0088) as files of an invented project: a curve that is drawn and a photograph, which are the pictures of the mockup. */
export const FIGURE_PATH = "figures/life-and-fracture.kqfigure";
export const CURVE_PATH = "figures/sn-curve.svg";
export const PHOTO_PATH = "figures/fractograph-b2-07.png";
export const CAPTION = "Fatigue life of the bonded joints. (a) Peak stress against cycles to failure for 46 coupons. (b) Fracture surface of coupon B2-07.";
export const ALT = "Two panels. Left: a curve that falls as the cycles grow, with one circle for each coupon. Right: a photograph of a fracture surface.";
export const JOURNAL_SIZES = { one: 90, oneHalf: 140, two: 190, dpi: 300, smallest: 7, largest: 12 };

const circles = Array.from({ length: 24 }, (_, i) => {
  const t = i / 23;
  return `<circle cx="${95 + t * 480}" cy="${(68 + 255 * (1 - Math.exp(-2.6 * t)) * 1.06 + ((i * 37) % 23) - 11).toFixed(0)}" r="5" fill="none" stroke="#d55e00" stroke-width="2"/>`;
}).join("");
export const CURVE = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420"><rect width="640" height="420" fill="#fff"/><path d="M70 30v330h540" fill="none" stroke="#222" stroke-width="1.5"/><path d="M90 60C170 190 300 262 590 318" fill="none" stroke="#0072b2" stroke-width="3"/>${circles}<g font-family="Arial, sans-serif" font-size="20" fill="#222"><text x="340" y="400" text-anchor="middle">Cycles to failure</text><text transform="translate(38 195) rotate(-90)" text-anchor="middle">Peak stress, MPa</text></g></svg>`;
const strokes = Array.from({ length: 34 }, (_, i) => `<path d="M${(i * 53) % 600} ${(i * 97) % 450}q40 ${20 + (i % 5) * 9} 96 ${(i % 7) * 6}" stroke="${i % 3 ? "#8b9284" : "#2e312c"}" stroke-width="${3 + (i % 4) * 3}" fill="none" stroke-linecap="round"/>`).join("");
const PHOTO = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450" viewBox="0 0 600 450"><rect width="600" height="450" fill="#5b5f57"/>${strokes}<circle cx="380" cy="190" r="46" fill="#a33b2a" opacity=".55"/><circle cx="210" cy="300" r="38" fill="#4d8b3a" opacity=".55"/><path d="M470 420h90" stroke="#fff" stroke-width="6"/></svg>`;

const sharp = createRequire(join(root, "packages/workbench-server/package.json"))("sharp") as (input: Buffer) => { resize(width: number): { png(): { toBuffer(): Promise<Buffer> } } };
export const photo = (width = 1200): Promise<Buffer> => sharp(Buffer.from(PHOTO)).resize(width).png().toBuffer();

export const hashOf = (content: string | Buffer): string => `sha256:${createHash("sha256").update(content).digest("hex")}`;
export function put(app: LibraryApp, path: string, content: string | Buffer): void {
  const target = join(app.fixture.projectDir, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

/** Writes the two pictures and the figure of the mockup. `dots`: how wide the photograph is, in pixels. */
export async function writeFigure(app: LibraryApp, change: Record<string, unknown> = {}, { curve = CURVE, dots = 1200 }: { curve?: string; dots?: number } = {}): Promise<void> {
  const picture = await photo(dots);
  put(app, CURVE_PATH, curve);
  put(app, PHOTO_PATH, picture);
  put(app, FIGURE_PATH, `${JSON.stringify({
    version: 1,
    width: 190,
    gap: 4,
    letters: { style: "a", size: 10 },
    rows: [{ panels: [{ path: CURVE_PATH, hash: hashOf(curve), share: 1 }, { path: PHOTO_PATH, hash: hashOf(picture), share: 1 }] }],
    caption: CAPTION,
    alt: ALT,
    dpi: 600,
    ...change,
  }, null, 2)}\n`);
}

/** The curve kept from a cell of a notebook that still has the code and the output of that run. */
export function keepCurve(app: LibraryApp): void {
  const [notebook, file] = ["notebooks/sn-panels.ipynb", "sn-panels-cell-1-output-1.svg"];
  put(app, notebook, JSON.stringify({
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {},
    cells: [{
      cell_type: "code",
      id: "c1",
      metadata: {},
      execution_count: 4,
      source: "ax.scatter(cycles, peak_stress)  # 46 coupons\nax.plot(life, fitted)",
      outputs: [{ output_type: "stream", name: "stdout", text: "slope -0.0712\n" }],
    }],
  }));
  put(app, `.kinquiria/kept-outputs/files/${file}`, CURVE);
  const record = JSON.stringify({
    schemaVersion: 1,
    name: "sn-panels-cell-1-output-1",
    file,
    kind: "figure",
    mime: "image/svg+xml",
    bytes: Buffer.byteLength(CURVE),
    hash: hashOf(CURVE),
    createdAt: "2026-12-01T10:00:00.000Z",
    source: { notebook, cellIndex: 0, cellId: "c1", output: 0, executionCount: 4 },
  });
  mkdirSync(layoutPath(app.fixture.projectDir, "keptOutputRecords"), { recursive: true });
  writeFileSync(layoutPath(app.fixture.projectDir, "keptOutputRecords", `${file}.artifact.json`), `${record}\n`);
}
/** Chooses for the main manuscript a journal whose rules say the sizes of a figure. */
export async function chooseJournal(app: LibraryApp): Promise<void> {
  const { id } = (await app.call("submission.rules.save", {
    name: "Composite Structures",
    source: "Guide for authors",
    takenOn: "2026-12-01",
    sections: [],
    statements: [],
    formats: [],
    figureSizes: JOURNAL_SIZES,
  })) as { id: string };
  const list = (await app.call("manuscript.list", {})) as { files: { path: string; document?: true }[]; main?: string };
  const path = list.main ?? (list.files.find(({ document }) => document) ?? list.files[0])?.path;
  await app.call("submission.check", { path, rules: id });
}

export const savedFigure = (app: LibraryApp) => JSON.parse(readFileSync(join(app.fixture.projectDir, FIGURE_PATH), "utf8"));
