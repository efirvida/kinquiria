/** The checks of a JSON file that other programs write too: a notebook, a map. They look at what is known and say nothing of the rest. */
export type Check = (value: unknown) => string | undefined;
export type Fields = Readonly<Record<string, Check>>;

export const string: Check = (v) => (typeof v === "string" ? undefined : "expected a string");
export const nonEmpty: Check = (v) =>
  typeof v === "string" && v !== "" ? undefined : "expected a non-empty string";

/** Check `value`'s known fields in the order given: required ones first, then optional ones. */
export function fields(
  value: Record<string, unknown>,
  path: string,
  required: Fields,
  optional: Fields,
  problems: string[],
): void {
  for (const [key, check] of Object.entries(required)) {
    if (value[key] === undefined) problems.push(`${path}.${key}: required`);
    else {
      const problem = check(value[key]);
      if (problem !== undefined) problems.push(`${path}.${key}: ${problem}`);
    }
  }
  for (const [key, check] of Object.entries(optional)) {
    if (value[key] === undefined) continue;
    const problem = check(value[key]);
    if (problem !== undefined) problems.push(`${path}.${key}: ${problem}`);
  }
}
