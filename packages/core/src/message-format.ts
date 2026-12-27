/**
 * The one language of what passes between the agents and the application (ADR-0091). One declaration gives the JSON Schema a
 * model is handed, the TypeScript type and the check, so the three cannot say different things. Objects are strict: a field
 * that is not declared is a problem. A format says what shape a message has; that an id it names exists is asked of the records.
 */
import type { ValidationProblem } from "./events.js";

/** The part of JSON Schema that is used, and all of it is checked. */
export interface MessageSchema {
  readonly type?: "object" | "array" | "string" | "integer" | "number" | "boolean";
  readonly description?: string;
  readonly properties?: Readonly<Record<string, MessageSchema>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: false;
  readonly items?: MessageSchema;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly enum?: readonly (string | number | boolean)[];
  readonly anyOf?: readonly MessageSchema[];
}

export interface Format<T> {
  readonly schema: MessageSchema;
  /** Carries the type only; it is never read. */
  readonly type?: T;
}
export type Said<F> = F extends Format<infer T> ? T : never;

type Formats = Readonly<Record<string, Format<unknown>>>;
type Flat<T> = { [K in keyof T]: T[K] } & {};

const about = (description: string | undefined) =>
  description === undefined ? {} : { description };

/** Words with something in them, at most `max` characters. */
export const words = (max: number, description?: string): Format<string> => ({
  schema: { type: "string", minLength: 1, maxLength: max, pattern: "\\S", ...about(description) },
});
/** Words that may be missing: an empty string says so. */
export const wordsOrNone = (max: number, description?: string): Format<string> => ({
  schema: { type: "string", maxLength: max, ...about(description) },
});
/** The id of a record, never its content. */
export const recordId = (description?: string): Format<string> => ({
  schema: {
    type: "string",
    minLength: 1,
    maxLength: 200,
    pattern: "^\\S+$",
    ...about(description),
  },
});
export const whole = (minimum: number, maximum: number, description?: string): Format<number> => ({
  schema: { type: "integer", minimum, maximum, ...about(description) },
});
export const amount = (description?: string): Format<number> => ({
  schema: { type: "number", ...about(description) },
});
export const yesNo = (description?: string): Format<boolean> => ({
  schema: { type: "boolean", ...about(description) },
});
export const choice = <const V extends readonly (string | number)[]>(
  values: V,
  description?: string,
): Format<V[number]> => ({ schema: { enum: values, ...about(description) } });
export const list = <T>(
  item: Format<T>,
  { min, max }: { readonly min?: number; readonly max: number },
): Format<readonly T[]> => ({
  schema: {
    type: "array",
    items: item.schema,
    ...(min === undefined ? {} : { minItems: min }),
    maxItems: max,
  },
});
export const fields = <R extends Formats, O extends Formats = Record<never, never>>(
  required: R,
  optional?: O,
): Format<
  Flat<{ readonly [K in keyof R]: Said<R[K]> } & { readonly [K in keyof O]?: Said<O[K]> }>
> => ({
  schema: {
    type: "object",
    properties: Object.fromEntries(
      Object.entries({ ...required, ...optional }).map(([name, format]) => [name, format.schema]),
    ),
    required: Object.keys(required),
    additionalProperties: false,
  },
});
/** One of several objects told apart by `kind`. */
export const oneKindOf = <const V extends Readonly<Record<string, Formats>>>(
  kinds: V,
): Format<
  {
    [K in keyof V & string]: Flat<
      { readonly kind: K } & { readonly [N in keyof V[K]]: Said<V[K][N]> }
    >;
  }[keyof V & string]
> => ({
  schema: {
    anyOf: Object.entries(kinds).map(
      ([kind, rest]) => fields({ kind: choice([kind]), ...rest }).schema,
    ),
  },
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const NAMES = {
  object: "an object",
  array: "a list",
  string: "a text",
  integer: "a whole number",
  number: "a number",
  boolean: "true or false",
} as const;

const isOf = (type: keyof typeof NAMES, value: unknown): boolean =>
  type === "object"
    ? isObject(value)
    : type === "array"
      ? Array.isArray(value)
      : type === "integer"
        ? Number.isSafeInteger(value)
        : type === "number"
          ? Number.isFinite(value)
          : typeof value === type;

/** What is wrong with a message, in words that whoever wrote it can act on. Empty: it follows the format. */
export function messageProblems(
  schema: MessageSchema,
  value: unknown,
  path = "$",
): ValidationProblem[] {
  const wrong = (message: string): ValidationProblem[] => [{ path, message }];
  if (schema.anyOf !== undefined) {
    // Only the kind it says it is has something to say about its fields.
    const kind = isObject(value) ? value.kind : undefined;
    const kinds = schema.anyOf.map((one) => one.properties?.kind?.enum?.[0]);
    const mine = schema.anyOf[kinds.indexOf(kind as string)];
    if (mine !== undefined) return messageProblems(mine, value, path);
    if (kinds.every((one) => one !== undefined))
      return [{ path: `${path}.kind`, message: `must be one of ${kinds.join(", ")}` }];
    return schema.anyOf.some((one) => messageProblems(one, value, path).length === 0)
      ? []
      : wrong("follows none of its forms");
  }
  if (schema.enum !== undefined && !schema.enum.includes(value as string))
    return wrong(`must be one of ${schema.enum.join(", ")}`);
  const { type } = schema;
  if (type !== undefined && !isOf(type, value)) return wrong(`must be ${NAMES[type]}`);
  const problems: ValidationProblem[] = [];
  if (typeof value === "string") {
    const { minLength = 0, maxLength = Number.POSITIVE_INFINITY, pattern } = schema;
    if (value.length < minLength) problems.push(...wrong("must not be empty"));
    else if (value.length > maxLength)
      problems.push(...wrong(`has ${value.length} characters; at most ${maxLength}`));
    else if (pattern !== undefined && !new RegExp(pattern, "u").test(value))
      problems.push(...wrong(pattern === "\\S" ? "must not be empty" : `must match ${pattern}`));
  }
  if (typeof value === "number") {
    const { minimum = Number.NEGATIVE_INFINITY, maximum = Number.POSITIVE_INFINITY } = schema;
    if (value < minimum || value > maximum)
      problems.push(...wrong(`must be from ${minimum} to ${maximum}`));
  }
  if (Array.isArray(value)) {
    const { minItems = 0, maxItems = Number.POSITIVE_INFINITY, items } = schema;
    if (value.length < minItems) problems.push(...wrong(`must have at least ${minItems}`));
    if (value.length > maxItems)
      problems.push(...wrong(`has ${value.length} items; at most ${maxItems}`));
    if (items !== undefined)
      for (const [at, item] of value.entries())
        problems.push(...messageProblems(items, item, `${path}[${at}]`));
  }
  if (isObject(value) && schema.properties !== undefined) {
    for (const name of schema.required ?? [])
      if (value[name] === undefined)
        problems.push({ path: `${path}.${name}`, message: "is required" });
    for (const [name, said] of Object.entries(value)) {
      const known = Object.hasOwn(schema.properties, name) ? schema.properties[name] : undefined;
      if (known !== undefined) {
        if (said !== undefined) problems.push(...messageProblems(known, said, `${path}.${name}`));
      } else if (schema.additionalProperties === false)
        problems.push({ path: `${path}.${name}`, message: "is not part of the message" });
    }
  }
  return problems;
}

/** The message, typed, or what is wrong with it. */
export function readMessage<T>(
  format: Format<T>,
  value: unknown,
):
  | { readonly said: T; readonly problems?: undefined }
  | { readonly said?: undefined; readonly problems: readonly ValidationProblem[] } {
  const problems = messageProblems(format.schema, value);
  return problems.length === 0 ? { said: value as T } : { problems };
}
