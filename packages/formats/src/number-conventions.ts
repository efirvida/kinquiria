/**
 * How each language writes a number (ADR-0022, amendment of 2026-12-24): "1,500" is one and a half in Spanish and fifteen
 * hundred in English. The conventions are those of Intl. A numeral that its language does not write is not read at all.
 */

export interface NumberConvention {
  readonly decimal: string;
  readonly group: string;
}

/** The convention of a language, by its code; undefined for one that Intl does not know. */
export function numberConvention(language: string): NumberConvention | undefined {
  try {
    if (Intl.NumberFormat.supportedLocalesOf(language).length === 0) return undefined;
    const parts = new Intl.NumberFormat(language, { numberingSystem: "latn" }).formatToParts(
      1234567.5,
    );
    const of = (type: string) => parts.find((part) => part.type === type)?.value;
    const decimal = of("decimal");
    // A language that groups with a space takes any of them, as every language may (ISO 80000-1).
    return decimal === undefined ? undefined : { decimal, group: of("group") ?? " " };
  } catch {
    return undefined;
  }
}

/** Whether two codes are of the same language, whatever their region. */
export const sameLanguage = (a: string, b: string): boolean => {
  const base = (code: string) => code.toLowerCase().split("-")[0];
  return base(a) === base(b);
};

/** A numeral without its grouping and with a point, its decimals as they are; undefined when this is not how it is written. */
export function readNumeral(
  numeral: string,
  { decimal, group }: NumberConvention,
): string | undefined {
  const [, sign = "", body = ""] = /^([−-]?)(.*)$/s.exec(numeral) ?? [];
  const [whole = "", decimals, ...more] = body.split(decimal);
  if (more.length > 0) return undefined;
  const separator = [group, " "].find((one) => whole.includes(one));
  const groups = separator === undefined ? [whole] : whole.split(separator);
  if (!groups.every((one) => /^\d+$/.test(one))) return undefined;
  if (
    groups.length > 1 &&
    !groups.every((one, at) => (at === 0 ? one.length <= 3 : one.length === 3))
  )
    return undefined;
  if (decimals === undefined) return sign + groups.join("");
  return /^\d+( \d{3})*$/.test(decimals)
    ? `${sign}${groups.join("")}.${decimals.replaceAll(" ", "")}`
    : undefined;
}

/** "1,500" or "1.500": a point or a comma that parts a group in some languages and the decimals in others. */
export const isAmbiguous = (numeral: string): boolean => /^[−-]?\d{1,3}[.,]\d{3}$/.test(numeral);
