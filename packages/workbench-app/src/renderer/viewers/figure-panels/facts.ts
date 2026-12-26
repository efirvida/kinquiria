/** What is measured of a figure, in words, beside what is asked for (figure-panels.html #sizes, #below). Nothing here says that a figure is right. */
import type { FigureFile, FigureLayout, FigureSizes, MeasuredPanel } from "@kinquiria/formats";
import { msg, plural } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
import { listOf } from "../../i18n/list.ts";
import type { IconName } from "../../ui/Icon";

export interface Fact {
  readonly icon: IconName;
  /** It is not what is asked for. */
  readonly off: boolean;
  readonly text: string;
}

/** Widths this near are the same: a printer's rule is no finer. */
const SAME_MM = 0.5;

export const shortNumber = (value: number, decimals = 1): string =>
  new Intl.NumberFormat(i18n.locale || "en", {
    maximumFractionDigits: decimals,
    useGrouping: false,
  }).format(value);

/** What was asked for and is not so, and what was asked for. */
function against(
  { smallest, largest }: { readonly smallest: number; readonly largest: number },
  least: number | undefined,
  most: number | undefined,
): { off: boolean; asked: string[] } {
  // A size a hair under is what is asked for, as it is printed.
  const [low, high] = [
    least !== undefined && smallest < least - 0.05,
    most !== undefined && largest > most + 0.05,
  ];
  const asked = [
    ...(least !== undefined && (low || !high)
      ? [i18n._(msg`At least ${{ least: shortNumber(least) }} is asked for.`)]
      : []),
    ...(most !== undefined && high
      ? [i18n._(msg`At most ${{ most: shortNumber(most) }} is asked for.`)]
      : []),
  ];
  return { off: low || high, asked };
}

export function factsOf(
  figure: FigureFile,
  layout: FigureLayout,
  measured: readonly MeasuredPanel[],
  sizes: FigureSizes,
  /** The panels without a picture, by their letters. */
  missing: readonly string[],
): Fact[] {
  const line = (icon: IconName, off: boolean, parts: readonly string[]): Fact => ({
    icon: off ? "alert" : icon,
    off,
    text: parts.join(" "),
  });
  const widths = [sizes.one, sizes.oneHalf, sizes.two].filter((one) => one !== undefined);
  const columns = listOf(widths.map((one) => shortNumber(one)));
  const facts = [
    line(
      "ruler",
      widths.length > 0 && !widths.some((one) => Math.abs(one - figure.width) <= SAME_MM),
      [
        // How high it is depends on every picture.
        missing.length > 0
          ? i18n._(msg`${{ width: shortNumber(layout.width) }} mm wide.`)
          : i18n._(
              msg`${{ width: shortNumber(layout.width) }} mm wide and ${{ height: shortNumber(layout.height) }} mm high.`,
            ),
        ...(widths.length === 0
          ? []
          : [
              i18n._(
                msg`${plural(
                  { count: widths.length },
                  {
                    one: `The column is ${columns} mm.`,
                    other: `The columns are ${columns} mm.`,
                  },
                )}`,
              ),
            ]),
      ],
    ),
  ];
  const { style, size } = figure.letters;
  if (style !== "none") {
    const { off, asked } = against(
      { smallest: size, largest: size },
      sizes.smallest,
      sizes.largest,
    );
    facts.push(
      line("type", off, [
        i18n._(msg`Letters of the panels: ${{ size: shortNumber(size) }} pt.`),
        ...(off ? asked : []),
      ]),
    );
  }
  for (const { name, kind, dpi, text } of measured) {
    if (text !== undefined) {
      const { off, asked } = against(text, sizes.smallest, sizes.largest);
      const [from, to] = [shortNumber(text.smallest), shortNumber(text.largest)];
      facts.push(
        line("type", off, [
          from === to
            ? i18n._(msg`Text inside panel ${{ name }}: ${{ size: from }} pt.`)
            : i18n._(msg`Text inside panel ${{ name }}: from ${{ from }} to ${{ to }} pt.`),
          ...(off ? asked : []),
        ]),
      );
    } else if (kind === "svg")
      facts.push(
        line("info", false, [
          i18n._(
            msg`Panel ${{ name }} has no text that can be measured. It may be drawn as shapes.`,
          ),
        ]),
      );
    if (dpi !== undefined) {
      const off = sizes.dpi !== undefined && Math.round(dpi) < sizes.dpi;
      facts.push(
        line("image", off, [
          i18n._(msg`Panel ${{ name }}: ${{ dpi: Math.round(dpi) }} dpi as printed.`),
          ...(sizes.dpi === undefined
            ? []
            : [i18n._(msg`At least ${{ least: shortNumber(sizes.dpi) }} is asked for.`)]),
        ]),
      );
    }
  }
  for (const name of missing)
    facts.push(
      line("info", true, [
        i18n._(msg`Panel ${{ name }} has no picture, so nothing of it is measured.`),
      ]),
    );
  const dots = measured.filter(({ kind }) => kind === "raster").map(({ name }) => name);
  const names = listOf(dots);
  if (dots.length > 0)
    facts.push(
      line("info", false, [
        i18n._(
          msg`${plural(
            { count: dots.length },
            {
              one: `The letters inside panel ${names} cannot be measured: they are dots of a picture.`,
              other: `The letters inside panels ${names} cannot be measured: they are dots of a picture.`,
            },
          )}`,
        ),
      ]),
    );
  return facts;
}
