/**
 * Where something that was read from a page is from: a figure, a table. The files that keep what was read (`.chart.json`,
 * `.table.json`) say it in the same way, and are checked with the same rules.
 */
export interface PrintedSource {
  /** What it is called there: "Figure 5", "Table 2". */
  readonly name: string;
  /** The work it is in, as it is cited: "Wang and Li 2022". Empty for a picture of the project itself. */
  readonly work: string;
  readonly doi?: string;
  /** The PDF or the image, in the project. */
  readonly path?: string;
  /** The library's source, when the PDF is of a library. */
  readonly ref?: string;
  readonly sha256?: string;
  readonly page?: number;
  /** Its box on its page, in points. */
  readonly box?: readonly [x: number, y: number, width: number, height: number];
}
export type Fields = Record<string, unknown>;
export const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
export const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
export const numbers = (value: unknown, length: number): boolean =>
  Array.isArray(value) && value.length === length && value.every(isNumber);
export const words = (value: unknown): value is string => typeof value === "string";
/** Absent, or as it must be. */
export const maybe = (value: unknown, is: (value: unknown) => boolean): boolean =>
  value === undefined || is(value);
/** Inside the project: never absolute, and never up. */
export const inProject = (value: unknown): boolean =>
  words(value) &&
  value !== "" &&
  !/^([/\\]|[A-Za-z]:)/.test(value) &&
  !value.split(/[/\\]/).includes("..");

/** What is wrong with where something says it is from. */
export function sourceProblem(source: unknown): string | undefined {
  if (!isFields(source) || !words(source.name) || !words(source.work))
    return "source: expected a name and a work";
  if (!maybe(source.path, inProject)) return "source.path: expected a path inside the project";
  if (![source.doi, source.ref, source.sha256].every((one) => maybe(one, words)))
    return "source: expected text";
  if (!maybe(source.page, isNumber) || !maybe(source.box, (box) => numbers(box, 4)))
    return "source: expected a page and a box";
  return undefined;
}
