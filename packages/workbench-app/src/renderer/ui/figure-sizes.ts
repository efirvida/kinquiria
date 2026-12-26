/** The sizes a journal asks of a figure, as they are typed: in the rules of the journal, and in a figure of several panels. */
import { FIGURE_SIZES, type FigureSizes } from "@kinquiria/formats";
import { msg } from "@lingui/core/runtime-macro";
import { i18n } from "../i18n/language.ts";

export type SizeKey = (typeof FIGURE_SIZES)[number];

export const sizeName = (size: SizeKey): string =>
  ({
    one: i18n._(msg`One column, mm`),
    oneHalf: i18n._(msg`One and a half, mm`),
    two: i18n._(msg`Two columns, mm`),
    dpi: i18n._(msg`Smallest resolution, dpi`),
    smallest: i18n._(msg`Smallest letter, pt`),
    largest: i18n._(msg`Largest letter, pt`),
  })[size];

export const sizesAsText = (sizes: FigureSizes | undefined): Record<SizeKey, string> =>
  Object.fromEntries(FIGURE_SIZES.map((size) => [size, String(sizes?.[size] ?? "")])) as Record<
    SizeKey,
    string
  >;

/** What was typed, without what is empty or is not a size; nothing when there is none. */
export function sizesIn(fields: Readonly<Record<SizeKey, unknown>>): FigureSizes | undefined {
  const given = FIGURE_SIZES.flatMap((size): [SizeKey, number][] => {
    const value = Number(fields[size] ?? "");
    return Number.isFinite(value) && value > 0 ? [[size, value]] : [];
  });
  return given.length === 0 ? undefined : Object.fromEntries(given);
}
