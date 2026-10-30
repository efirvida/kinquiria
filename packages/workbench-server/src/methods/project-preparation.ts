import { anything, array, nonEmpty, object, oneOf, type Schema, validate } from "../schema.js";

export const PREPARED_READS = [
  "library.libraries",
  "library.sources",
  "library.source",
  "library.sameWork",
  "discover.providers",
  "discover.saved.list",
  "discover.runs",
  "discover.run",
  "discover.expansions",
  "discover.expansion",
  "discover.concepts",
  "keywords.project.list",
  "keywords.recognise",
] as const;
export const preparationStage = object(
  {
    stage: oneOf(["libraries", "saved-search-results", "comments", "keywords"]),
    status: oneOf(["loading", "loaded", "unavailable"]),
  },
  { reason: nonEmpty() },
);
export const preparationProgress = object({
  projectPath: nonEmpty(),
  ...{
    stage: preparationStage,
  },
});
export interface PreparedRecord {
  readonly method: string;
  readonly params: unknown;
  readonly result: unknown;
}
type ReadSchemas = { readonly params: Schema<unknown>; readonly result: Schema<unknown> };
let readSchemas: ((method: (typeof PREPARED_READS)[number]) => ReadSchemas) | undefined;
/** `methods.ts` hands over its table once it exists; importing it here would make the two files wait on each other. */
export function bindPreparedReadSchemas(
  lookup: (method: (typeof PREPARED_READS)[number]) => ReadSchemas,
): void {
  readSchemas = lookup;
}
const preparedRecord: Schema<PreparedRecord> = {
  check(value, path, problems) {
    const shape = object({ method: oneOf(PREPARED_READS), params: anything(), result: anything() });
    const errors = validate(shape, value, path);
    problems.push(...errors);
    if (errors.length) return;
    const record = value as PreparedRecord;
    if (readSchemas === undefined) throw new Error("the prepared read schemas are not bound yet");
    const schema = readSchemas(record.method as (typeof PREPARED_READS)[number]);
    schema.params.check(record.params, `${path}.params`, problems);
    schema.result.check(record.result, `${path}.result`, problems);
  },
};
export const preparationSnapshot = object({
  projectPath: nonEmpty(),
  stages: array(preparationStage),
  records: array(preparedRecord),
});
export const SERVER_PROJECT_METHODS = {
  "project.prepare": { params: object({}), result: preparationSnapshot },
} as const;
