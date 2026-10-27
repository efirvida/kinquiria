import { METHODS } from "../methods.js";
import { anything, array, nonEmpty, object, oneOf, type Schema, validate } from "../schema.js";

export const PREPARED_READS = [
  "library.libraries", "library.sources", "library.source", "library.sameWork",
  "discover.providers", "discover.saved.list", "discover.runs", "discover.run",
  "discover.expansions", "discover.expansion", "discover.concepts", "keywords.project.list", "keywords.recognise",
] as const;
export const preparationStage = object({
  stage: oneOf(["libraries", "saved-search-results", "comments", "keywords"]),
  status: oneOf(["loading", "loaded", "unavailable"]),
}, { reason: nonEmpty() });
export const preparationProgress = object({ projectPath: nonEmpty(), ...{
  stage: preparationStage,
} });
export interface PreparedRecord { readonly method: string; readonly params: unknown; readonly result: unknown }
const preparedRecord: Schema<PreparedRecord> = {
  check(value, path, problems) {
    const shape = object({ method: oneOf(PREPARED_READS), params: anything(), result: anything() });
    const errors = validate(shape, value, path);
    problems.push(...errors);
    if (errors.length) return;
    const record = value as PreparedRecord;
    const schema = METHODS[record.method as typeof PREPARED_READS[number]];
    schema.params.check(record.params, `${path}.params`, problems);
    schema.result.check(record.result, `${path}.result`, problems);
  },
};
export const preparationSnapshot = object({
  projectPath: nonEmpty(), stages: array(preparationStage), records: array(preparedRecord),
});
export const SERVER_PROJECT_METHODS = {
  "project.prepare": { params: object({}), result: preparationSnapshot },
} as const;
