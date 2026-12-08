/**
 * Values from the ledger (ADR-0068 decision 5; M4e of Phase M). `\kqvalue{<entity>/<field>}` prints one admitted scalar,
 * resolved by the rule `@kinquiria/writing` uses for `{{value:<id>#<field>}}` (`resolveValue`): the entity must be
 * admitted, its live bytes must be its admitted revision, the field (a dotted path) must exist and be a scalar. Nothing
 * is guessed and nothing is read from drifted bytes.
 *
 * Which ledger: the project keeps none of its own in the workbench; each library keeps one under its root (ADR-0016, as
 * `library-exclude.ts` reads it). The entity is looked for in the libraries in path order and the first that has it
 * admitted answers. A library without a ledger is skipped, and none is created.
 *
 * Formatting: the value is printed as the ledger holds it, `String(value)` as `writing.ts` does, escaped for TeX. No
 * rounding, grouping, units or locale; the record lists number formatting as not decided.
 */
import { admittedValues, type LedgerSnapshot, resolveValue } from "@kinquiria/writing";
import { type Resolution, type Resolvers, texEscape } from "./kq-preprocess.js";

/** The words for each way a value can fail to resolve, from the code of `resolveValue`. */
const WORDS = {
  entity_unknown: (detail: string) => `not admitted: ${detail}`,
  entity_drifted: (detail: string) => `drifted: ${detail}`,
  field_missing: (detail: string) => detail,
  not_scalar: (detail: string) => detail,
} as const;

/** `<entity>/<field>` at the first slash; the field is a dotted path. */
export function splitValueName(name: string): { entity: string; field: string } | undefined {
  const slash = name.indexOf("/");
  if (slash <= 0 || slash === name.length - 1) return undefined;
  return { entity: name.slice(0, slash), field: name.slice(slash + 1) };
}

/** `roots` are the folders that may hold a ledger, in the order they are searched. Read at the first use, once per build. */
export function valueResolvers(roots: () => readonly string[]): Resolvers {
  let snapshots: Promise<LedgerSnapshot[]> | undefined;
  const open = () =>
    (snapshots ??= (async () => {
      const found: LedgerSnapshot[] = [];
      for (const root of roots()) {
        const snapshot = await admittedValues(root);
        if (snapshot !== undefined) found.push(snapshot);
      }
      return found;
    })());
  return {
    async value(entity: string, field: string): Promise<Resolution> {
      let held: LedgerSnapshot[];
      try {
        held = await open();
      } catch (error) {
        return { ok: false, reason: `the ledger could not be read: ${(error as Error).message}` };
      }
      if (held.length === 0) return { ok: false, reason: "the project has no ledger" };
      const snapshot = held.find((one) => one.byId.has(entity)) ?? (held[0] as LedgerSnapshot);
      const resolved = resolveValue(snapshot, entity, field);
      if (!resolved.ok) return { ok: false, reason: WORDS[resolved.code](resolved.detail) };
      return {
        ok: true,
        comment: `${entity}/${field}: ${resolved.entity.kind} ${resolved.entity.id}, revision ${resolved.canonicalHash}`,
        body: texEscape(String(resolved.value)),
      };
    },
  };
}
