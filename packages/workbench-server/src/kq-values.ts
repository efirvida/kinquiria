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

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { texEscape } from "@kinquiria/formats";
import type { OwnValue } from "@kinquiria/ledger";
import { type AdmittedValues, admittedValues, resolveValue } from "@kinquiria/writing";
import type { Resolution, Resolvers } from "./kq-preprocess.js";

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

/** What a value that does not resolve says, in the words the build puts in the PDF. */
export const valueReason = (code: keyof typeof WORDS, detail: string): string =>
  WORDS[code](detail);

/** A scalar of the ledger as the PDF prints it, before TeX escaping. */
export const printed = (value: string | number | boolean | null): string => String(value);

/** The same digits in TeX; a negative number begins with a minus, which outside a formula TeX would print as a hyphen. */
const texNumber = (value: string): string =>
  /^[-−][\d.]/.test(value) ? `$-$${texEscape(value.slice(1))}` : texEscape(value);

/** What every ledger record carries for its own bookkeeping: not values of the study. */
const BOOKKEEPING = new Set(["schemaVersion", "kind", "id", "canonicalHash"]);
/** What says how the study is held together, and what was looked at: records with nothing to print. */
const ABOUT_OTHERS = new Set(["evidence-link", "check", "problem", "problem-link"]);
const HASH = /^sha256:[0-9a-f]{64}$/;
const MAX_VALUES = 500;
const MAX_DEPTH = 4;

function scalarPaths(content: unknown, prefix: string, depth: number, out: string[]): void {
  if (typeof content !== "object" || content === null || Array.isArray(content)) return;
  for (const [name, value] of Object.entries(content)) {
    if (prefix === "" && BOOKKEEPING.has(name)) continue;
    const path = prefix === "" ? name : `${prefix}.${name}`;
    if (typeof value === "string" && HASH.test(value)) continue;
    if (value === null || ["string", "number", "boolean"].includes(typeof value)) out.push(path);
    else if (depth < MAX_DEPTH) scalarPaths(value, path, depth + 1, out);
  }
}

/**
 * What there is to print of a record: every scalar of a claim or a run; of a number of a kept table, the number and what its table says beside it;
 * of a kept figure or table, nothing, since its title and its hash are not values (ADR-0084); of evidence, checks and open problems, nothing.
 */
function fieldsOf(kind: string, content: unknown): string[] {
  if (ABOUT_OTHERS.has(kind)) return [];
  const { type } = content as Partial<OwnValue>;
  if (kind === "artifact" && type !== undefined) {
    if (type === "value")
      return ["value", "uncertainty", "low", "high", "n"].filter(
        (name) => name in (content as object),
      );
    if (["figure", "table"].includes(type)) return [];
  }
  const fields: string[] = [];
  scalarPaths(content, "", 1, fields);
  return fields;
}

export interface ListedValue {
  readonly entity: string;
  readonly kind: string;
  readonly field: string;
  readonly ok: boolean;
  /** As the PDF prints it; absent for a value that does not resolve. */
  readonly value?: string;
  readonly reason?: string;
  /** The record of a number of a kept table, as it was admitted. */
  readonly own?: OwnValue;
}

/**
 * What there is to print of every admitted entity, resolved by the rule the build uses (`resolveValue`, the first library that
 * has the entity), so that a value and its reason are the ones `\kqvalue` would give. The names of the fields of a drifted
 * entity are read from its live file (names only: no value is read from drifted bytes). At most MAX_VALUES values.
 */
export async function listValues(roots: () => readonly string[]): Promise<ListedValue[]> {
  const snapshots: AdmittedValues[] = [];
  for (const root of roots()) {
    const snapshot = await admittedValues(root);
    if (snapshot !== undefined) snapshots.push(snapshot);
  }
  const out: ListedValue[] = [];
  const seen = new Set<string>();
  for (const snapshot of snapshots) {
    for (const entity of snapshot.entities) {
      // A library keeps its own records (keywords, import records) in the same ledger: they are not values of the study.
      if (entity.path.startsWith("library/") || seen.has(entity.id) || out.length >= MAX_VALUES)
        continue;
      seen.add(entity.id);
      let content: unknown;
      try {
        content = JSON.parse(readFileSync(join(snapshot.root, entity.path), "utf8"));
      } catch {
        continue;
      }
      if (typeof content !== "object" || content === null) continue;
      const own =
        entity.kind === "artifact" && (content as Partial<OwnValue>).type === "value"
          ? { own: content as OwnValue }
          : {};
      for (const field of fieldsOf(entity.kind, content)) {
        if (out.length >= MAX_VALUES) break;
        const resolved = resolveValue(snapshot, entity.id, field);
        out.push(
          resolved.ok
            ? {
                entity: entity.id,
                kind: entity.kind,
                field,
                ok: true,
                value: printed(resolved.value),
                ...own,
              }
            : {
                entity: entity.id,
                kind: entity.kind,
                field,
                ok: false,
                reason: valueReason(resolved.code, resolved.detail),
              },
        );
      }
    }
  }
  return out;
}

/** `roots` are the folders that may hold a ledger, in the order they are searched. Read at the first use, once per build. */
export function valueResolvers(roots: () => readonly string[]): Resolvers {
  let snapshots: Promise<AdmittedValues[]> | undefined;
  const open = () =>
    (snapshots ??= (async () => {
      const found: AdmittedValues[] = [];
      for (const root of roots()) {
        const snapshot = await admittedValues(root);
        if (snapshot !== undefined) found.push(snapshot);
      }
      return found;
    })());
  return {
    async value(entity: string, field: string): Promise<Resolution> {
      let held: AdmittedValues[];
      try {
        held = await open();
      } catch (error) {
        return { ok: false, reason: `the ledger could not be read: ${(error as Error).message}` };
      }
      if (held.length === 0) return { ok: false, reason: "the project has no ledger" };
      const snapshot = held.find((one) => one.byId.has(entity)) ?? (held[0] as AdmittedValues);
      const resolved = resolveValue(snapshot, entity, field);
      if (!resolved.ok) return { ok: false, reason: WORDS[resolved.code](resolved.detail) };
      return {
        ok: true,
        comment: `${entity}/${field}: ${resolved.entity.kind} ${resolved.entity.id}, revision ${resolved.canonicalHash}`,
        body: texNumber(printed(resolved.value)),
      };
    },
  };
}
