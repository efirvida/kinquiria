/**
 * `<name>.kqfigure` (ADR-0088): a figure of several panels, made of pictures the project has. It holds which picture goes where,
 * never the pictures: each is named by its path, with the hash it had when it was put there. It is a file of the project like any
 * other: it is opened, saved, renamed and undone by the document host.
 */
import { inProject, isFields, isNumber, maybe, words } from "./printed-source.js";

export const FIGURE_SUFFIX = ".kqfigure";
export const FIGURE_FOLDER = "figures";
export const isFigureFile = (path: string): boolean => path.toLowerCase().endsWith(FIGURE_SUFFIX);
/** What a picture made from a figure is called, beside it. */
export const figureOutput = (path: string, extension: "svg" | "png"): string =>
  `${path.slice(0, -FIGURE_SUFFIX.length)}.${extension}`;

/** The pictures that can be a panel, by their name. */
export const isPanelPicture = (path: string): boolean => /\.(png|jpe?g|svg)$/i.test(path);

export const LETTER_STYLES = ["a", "(a)", "A", "none"] as const;
export type LetterStyle = (typeof LETTER_STYLES)[number];

/** The sizes a journal asks of a figure. What it does not say is not there. */
export interface FigureSizes {
  /** The widths of its columns, in mm: one, one and a half, two. */
  readonly one?: number;
  readonly oneHalf?: number;
  readonly two?: number;
  /** The smallest resolution, in dots per inch. */
  readonly dpi?: number;
  /** The smallest and the largest letter, in points. */
  readonly smallest?: number;
  readonly largest?: number;
}
export const FIGURE_SIZES = ["one", "oneHalf", "two", "dpi", "smallest", "largest"] as const;

export interface FigurePanel {
  readonly path: string;
  /** `sha256:` of the picture when it was put here. */
  readonly hash: string;
  /** How wide it is beside the others of its row: 2 is twice as wide as 1. */
  readonly share: number;
}
export interface FigureRow {
  readonly panels: readonly FigurePanel[];
}
export interface FigureFile {
  readonly version: 1;
  /** In mm. */
  readonly width: number;
  readonly gap: number;
  /** In points. */
  readonly letters: { readonly style: LetterStyle; readonly size: number };
  readonly rows: readonly FigureRow[];
  readonly caption: string;
  /** What it shows, for a person who cannot see it. */
  readonly alt: string;
  /** The dots per inch of the PNG. */
  readonly dpi: number;
  /** The sizes the person typed to compare with; without them it is compared with the journal of the manuscript. */
  readonly sizes?: FigureSizes;
  /** What the agent proposed, waiting for the person. */
  readonly proposed?: {
    readonly caption: string;
    readonly alt: string;
    readonly by: string;
    /** How many of its sentences were left out, for a number that no run says. */
    readonly leftOut?: number;
  };
  /** The revisions of the pictures as they were written last. */
  readonly made?: { readonly svg: string; readonly png: string };
}

/** A letter for each panel, and no more than there are letters. */
export const MAX_PANELS = 26;
export const FIGURE_DPI = [300, 600, 1200] as const;
const HASH = /^sha256:[0-9a-f]{64}$/;
const within =
  (low: number, high: number) =>
  (value: unknown): boolean =>
    isNumber(value) && value >= low && value <= high;

export function sizesProblem(sizes: unknown): string | undefined {
  if (!isFields(sizes)) return "expected the sizes of a figure";
  for (const key of FIGURE_SIZES)
    if (!maybe(sizes[key], (value) => isNumber(value) && value > 0))
      return `${key}: expected a number above 0`;
  return undefined;
}

const LIMITS = {
  width: [10, 1000],
  gap: [0, 100],
  dpi: [72, 2400],
} as const;

/** The problems of a parsed file; the first is said. */
export function validateFigure(value: unknown): string[] {
  if (!isFields(value) || value.version !== 1) return ["expected a figure, version 1"];
  for (const key of ["width", "gap", "dpi"] as const) {
    const [low, high] = LIMITS[key];
    if (!within(low, high)(value[key])) return [`${key}: expected a number from ${low} to ${high}`];
  }
  const { letters } = value;
  if (
    !isFields(letters) ||
    !LETTER_STYLES.some((style) => style === letters.style) ||
    !within(1, 100)(letters.size)
  )
    return ["letters: expected a style and a size"];
  if (!words(value.caption) || !words(value.alt))
    return ["expected a caption and an alternative text"];
  if (!Array.isArray(value.rows)) return ["rows: expected a list"];
  let count = 0;
  for (const [at, row] of value.rows.entries()) {
    if (!isFields(row) || !Array.isArray(row.panels) || row.panels.length === 0)
      return [`rows[${at}]: expected its panels`];
    for (const [place, panel] of row.panels.entries()) {
      count++;
      const where = `rows[${at}].panels[${place}]`;
      if (!isFields(panel) || !inProject(panel.path))
        return [`${where}: expected a path inside the project`];
      if (!words(panel.hash) || !HASH.test(panel.hash)) return [`${where}: expected a hash`];
      if (!within(0.01, 100)(panel.share)) return [`${where}: expected a share`];
    }
  }
  if (count > MAX_PANELS) return [`expected ${MAX_PANELS} panels at most`];
  if (value.sizes !== undefined) {
    const problem = sizesProblem(value.sizes);
    if (problem !== undefined) return [`sizes: ${problem}`];
  }
  const { proposed, made } = value;
  if (
    proposed !== undefined &&
    !(
      isFields(proposed) &&
      [proposed.caption, proposed.alt, proposed.by].every(words) &&
      maybe(proposed.leftOut, isNumber)
    )
  )
    return ["proposed: expected a caption, an alternative text and who proposed them"];
  if (made !== undefined && !(isFields(made) && words(made.svg) && words(made.png)))
    return ["made: expected the revisions of the pictures"];
  return [];
}

/** The figure of a text, or what is wrong with it in words. */
export function parseFigure(text: string): FigureFile | { readonly problem: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { problem: "not valid JSON" };
  }
  const [problem] = validateFigure(value);
  return problem === undefined ? (value as FigureFile) : { problem };
}

/** The text of a figure file. */
export const serializeFigure = (figure: FigureFile): string =>
  `${JSON.stringify(figure, null, 2)}\n`;

/** A figure with nothing in it: as wide as two columns of most journals. */
export const newFigure = (panels: readonly FigurePanel[] = []): FigureFile => ({
  version: 1,
  width: 180,
  gap: 4,
  letters: { style: "a", size: 10 },
  rows: panels.length === 0 ? [] : [{ panels }],
  caption: "",
  alt: "",
  dpi: 600,
});

export const panelsOf = (figure: Pick<FigureFile, "rows">): readonly FigurePanel[] =>
  figure.rows.flatMap(({ panels }) => panels);

/** The letter of a panel as it is printed; empty when the figure has none. */
export function letterOf(at: number, style: LetterStyle): string {
  if (style === "none") return "";
  const letter = String.fromCharCode(97 + at);
  return style === "A" ? letter.toUpperCase() : style === "(a)" ? `(${letter})` : letter;
}
