import type { ChartKind, ChartScale, ChartValue } from "@kinquiria/formats";
import { msg } from "@lingui/core/macro";
import { i18n } from "../../i18n/language";

/** The kinds that can be read now; the others of ADR-0082 decision 4 are not offered until they are built. */
export const kinds = (): readonly (readonly [ChartKind, string])[] => [
  ["points", i18n._(msg`Points`)],
  ["lines", i18n._(msg`Lines`)],
  ["bars", i18n._(msg`Bars`)],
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
/** A value as it is read on screen. */
export function shownValue(
  value: ChartValue["x"],
  uncertainty: number | undefined,
  scale: ChartScale,
): string {
  if (typeof value === "string") return value;
  if (scale === "date") return new Date(Math.round(value / DAY) * DAY).toISOString().slice(0, 10);
  if (value !== 0 && (Math.abs(value) >= 1e6 || Math.abs(value) < 1e-3))
    return value.toExponential(2);
  const digits =
    uncertainty === undefined || uncertainty <= 0
      ? 3
      : Math.min(6, Math.max(0, -Math.floor(Math.log10(uncertainty))));
  return value.toLocaleString(i18n.locale, { maximumFractionDigits: digits });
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
