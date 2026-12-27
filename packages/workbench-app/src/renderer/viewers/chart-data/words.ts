import type { ChartKind, ChartScale, ChartValue } from "@kinquiria/formats";
import { msg } from "@lingui/core/macro";
import { i18n } from "../../i18n/language";

/** The kinds that can be read now; the others of ADR-0082 decision 4 are not offered until they are built. */
export const kinds = (): readonly (readonly [ChartKind, string])[] => [
  ["points", i18n._(msg`Points`)],
  ["lines", i18n._(msg`Lines`)],
  ["bars", i18n._(msg`Bars`)],
  ["stacked", i18n._(msg`Stacked bars`)],
  ["histogram", i18n._(msg`Histogram`)],
  ["boxes", i18n._(msg`Box plot`)],
  ["polar", i18n._(msg`Polar`)],
  ["ternary", i18n._(msg`Ternary`)],
  ["map", i18n._(msg`Colour map`)],
];
export const scales = (): readonly (readonly [ChartScale, string])[] => [
  ["linear", i18n._(msg`Linear`)],
  ["log10", i18n._(msg`Logarithmic`)],
  ["log2", i18n._(msg`Logarithmic, base 2`)],
  ["ln", i18n._(msg`Logarithmic, base e`)],
  ["date", i18n._(msg`Dates`)],
  ["category", i18n._(msg`Categories`)],
];

const DAY = 86_400_000;
/** A number below zero has a minus sign, and not a hyphen. */
const minus = (text: string) => text.replace("-", "−");
/** A value as it is read on screen. */
export function shownValue(
  value: ChartValue["x"],
  uncertainty: number | undefined,
  scale: ChartScale,
): string {
  if (typeof value === "string") return value;
  if (scale === "date") return new Date(Math.round(value / DAY) * DAY).toISOString().slice(0, 10);
  if (value !== 0 && (Math.abs(value) >= 1e7 || Math.abs(value) < 1e-3)) return shownAmount(value);
  const digits =
    uncertainty === undefined || uncertainty <= 0
      ? 3
      : Math.min(6, Math.max(0, -Math.floor(Math.log10(uncertainty))));
  return minus(value.toLocaleString(i18n.locale, { maximumFractionDigits: digits }));
}
/** ±: a part of the value on a logarithmic axis, days on one of dates, an amount on the others. */
export function shownUncertainty(
  value: ChartValue["x"],
  uncertainty: number | undefined,
  scale: ChartScale,
): string {
  if (uncertainty === undefined || typeof value === "string") return "";
  if (scale === "date")
    return i18n._(msg`${{ days: Number((uncertainty / DAY).toPrecision(1)) }} d`);
  if (scale.startsWith("log") || scale === "ln")
    return `${Number(((100 * uncertainty) / Math.abs(value)).toPrecision(2)).toLocaleString(i18n.locale)} %`;
  return Number(uncertainty.toPrecision(2)).toLocaleString(i18n.locale, {
    maximumSignificantDigits: 2,
  });
}
/** A number as it is read on screen, with so many digits; the very great and the very small as a power of ten. */
export function shownAmount(value: number, digits = 3): string {
  const size = Math.abs(value);
  const [own = "", power = ""] = value.toExponential().split("e");
  if (value !== 0 && (size >= 1e7 || size < 1e-4))
    return `${minus(Number(Number(own).toPrecision(digits)).toLocaleString(i18n.locale))} × 10${[...String(Number(power))].map((one) => RAISED[one]).join("")}`;
  return minus(value.toLocaleString(i18n.locale, { maximumSignificantDigits: digits }));
}
const RAISED: Readonly<Record<string, string>> = {
  "-": "⁻",
  ...Object.fromEntries([..."⁰¹²³⁴⁵⁶⁷⁸⁹"].map((raised, digit) => [digit, raised])),
};
/** The unit that the name of an axis ends with: "Stress amplitude (MPa)". */
export const unitOf = (label: string): string =>
  /[([]([^()[\]]+)[)\]]\s*$/.exec(label)?.[1]?.trim() ?? "";
