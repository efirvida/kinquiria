/**
 * A tiny runtime schema language. One declaration gives the TypeScript type and the check that
 * runs on params, results and events, so the protocol types and the validators cannot drift.
 * Objects are strict: an unknown field is a problem. `undefined` counts as absent.
 */
export interface Schema<T> {
  readonly check: (value: unknown, path: string, problems: string[]) => void;
  /** Type carrier only; never read. */
  readonly type?: T;
}
export type Infer<S> = S extends Schema<infer T> ? T : never;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const scalar = <T>(name: string, test: (value: unknown) => boolean): Schema<T> => ({
  check: (value, path, problems) => {
    if (!test(value)) problems.push(`${path}: expected ${name}`);
  },
});

export const str = (): Schema<string> => scalar("a string", (v) => typeof v === "string");
export const nonEmpty = (): Schema<string> =>
  scalar("a non-empty string", (v) => typeof v === "string" && v.trim() !== "");
export const bool = (): Schema<boolean> => scalar("a boolean", (v) => typeof v === "boolean");
export const int = (): Schema<number> => scalar("an integer", (v) => Number.isSafeInteger(v));
export const num = (): Schema<number> => scalar("a number", (v) => Number.isFinite(v));
/** Any value, for opaque payloads (a locator owned by core). */
export const anything = (): Schema<unknown> => ({ check: () => undefined });
export const lit = <const V extends string | number | boolean>(expected: V): Schema<V> =>
  scalar(JSON.stringify(expected), (v) => v === expected);

export const oneOf = <const V extends readonly string[]>(values: V): Schema<V[number]> =>
  scalar(`one of ${values.join(", ")}`, (v) => typeof v === "string" && values.includes(v));

export const array = <T>(item: Schema<T>): Schema<readonly T[]> => ({
  check: (value, path, problems) => {
    if (!Array.isArray(value)) return void problems.push(`${path}: expected an array`);
    value.forEach((entry, index) => {
      item.check(entry, `${path}[${index}]`, problems);
    });
  },
});

export const record = <T>(item: Schema<T>): Schema<Readonly<Record<string, T>>> => ({
  check: (value, path, problems) => {
    if (!isRecord(value)) return void problems.push(`${path}: expected an object`);
    for (const [key, entry] of Object.entries(value)) item.check(entry, `${path}.${key}`, problems);
  },
});

export const nullable = <T>(inner: Schema<T>): Schema<T | null> => ({
  check: (value, path, problems) => {
    if (value !== null) inner.check(value, path, problems);
  },
});

type Shape = Record<string, Schema<unknown>>;
type Flat<T> = { [K in keyof T]: T[K] } & {};
type ObjectOf<R extends Shape, O extends Shape> = Flat<
  { readonly [K in keyof R]: Infer<R[K]> } & { readonly [K in keyof O]?: Infer<O[K]> }
>;

export function object<R extends Shape, O extends Shape = Record<never, never>>(
  required: R,
  optional?: O,
): Schema<ObjectOf<R, O>> {
  const optionalShape: Shape = optional ?? {};
  return {
    check: (value, path, problems) => {
      if (!isRecord(value)) return void problems.push(`${path}: expected an object`);
      for (const [key, schema] of Object.entries(required)) {
        if (value[key] === undefined) problems.push(`${path}.${key}: required`);
        else schema.check(value[key], `${path}.${key}`, problems);
      }
      for (const [key, entry] of Object.entries(value)) {
        if (entry === undefined || Object.hasOwn(required, key)) continue;
        const schema = Object.hasOwn(optionalShape, key) ? optionalShape[key] : undefined;
        if (schema === undefined) problems.push(`${path}.${key}: unknown field`);
        else schema.check(entry, `${path}.${key}`, problems);
      }
    },
  };
}

type Variants = Record<string, Schema<unknown>>;
type VariantOf<K extends string, V extends Variants> = {
  [N in keyof V & string]: Infer<V[N]> extends infer T ? { readonly [P in K]: N } & T : never;
}[keyof V & string];

/**
 * One of several objects, told apart by the value of the field `tag`. Each variant is the object WITHOUT that
 * field; the field's value names the variant.
 */
export function variants<const K extends string, V extends Variants>(
  tag: K,
  byName: V,
): Schema<Flat<VariantOf<K, V>>> {
  return {
    check: (value, path, problems) => {
      if (!isRecord(value)) return void problems.push(`${path}: expected an object`);
      const name = value[tag];
      if (name === undefined) return void problems.push(`${path}.${tag}: required`);
      const variant =
        typeof name === "string" && Object.hasOwn(byName, name) ? byName[name] : undefined;
      if (variant === undefined)
        return void problems.push(
          `${path}.${tag}: expected one of ${Object.keys(byName).join(", ")}`,
        );
      const { [tag]: _tag, ...rest } = value;
      variant.check(rest, path, problems);
    },
  };
}

export function validate(schema: Schema<unknown>, value: unknown, root = "$"): string[] {
  const problems: string[] = [];
  schema.check(value, root, problems);
  return problems;
}

/** A union told apart by the string field `tag`, so a problem names the one branch that failed. */
export const tagged = <const M extends Record<string, Schema<unknown>>>(
  tag: string,
  branches: M,
): Schema<Infer<M[keyof M]>> => ({
  check: (value, path, problems) => {
    if (!isRecord(value)) return void problems.push(`${path}: expected an object`);
    const name = value[tag];
    if (typeof name !== "string" || !Object.hasOwn(branches, name))
      return void problems.push(
        `${path}.${tag}: expected one of ${Object.keys(branches).join(", ")}`,
      );
    (branches[name] as Schema<unknown>).check(value, path, problems);
  },
});
