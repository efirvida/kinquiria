/**
 * Dollars as the language writes them. What is under a cent is said so: `$0.00` would read as free. `short`: `$5`, not `$5.00`.
 */
export function dollars(cost: number, locale: string, short = false): string {
  const written = (value: number) =>
    value.toLocaleString(locale, {
      style: "currency",
      currency: "USD",
      currencyDisplay: "narrowSymbol",
      ...(short ? { trailingZeroDisplay: "stripIfInteger" } : {}),
    });
  return cost > 0 && cost < 0.01 ? `< ${written(0.01)}` : written(cost);
}

/** A number of tokens a person can compare: `4.82 M`, `16.1 M`, `820 k`, `512`. */
export function tokens(count: number, locale: string): string {
  const written = (value: number, digits: number) =>
    value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (count >= 9_995_000) return `${written(count / 1e6, 1)} M`;
  if (count >= 999_500) return `${written(count / 1e6, 2)} M`;
  if (count >= 1000) return `${written(count / 1e3, 0)} k`;
  return written(count, 0);
}
