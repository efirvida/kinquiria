/**
 * The pure parts of editing a reference already in a library (ADR-0057): which fields change, what
 * the `typed` mark of a reference says, and which keywords a person adds. Reading and writing are in
 * `library-service.ts`; the records are in `packages/library/src/source-edits.ts`.
 */
import {
  type SourceEditChange,
  type SourceEditField,
  type SourceEditRecord,
  type SourceEditValue,
  sameEditValue,
  type TypedByPerson,
  typedBySourceEdits,
} from "@kinquiria/library";
import { normalizeKeyword } from "@kinquiria/library/keywords";

/**
 * The changes an edit makes. `edits` holds the validated values (`null` clears the field); a field
 * that already says that is left out, so an edit that changes nothing writes nothing.
 */
export function planChanges(
  current: Readonly<Partial<Record<SourceEditField, string | readonly string[]>>>,
  edits: Readonly<Record<string, unknown>>,
  fields: readonly SourceEditField[],
): SourceEditChange[] {
  const changes: SourceEditChange[] = [];
  for (const field of fields) {
    if (!(field in edits)) continue;
    const to = edits[field] as SourceEditValue;
    const from = current[field] ?? null;
    if (sameEditValue(from, to)) continue;
    changes.push({ field, from, to });
  }
  return changes;
}

/**
 * The keywords a person attaches (ADR-0057 decision 9): each typed label once by normal form, and the
 * first label the reference already has, if any (`has`). A keyword the library holds elsewhere is not
 * `has`: it attaches like a new one.
 */
export function keywordsToAdd(
  typed: readonly string[],
  printed: readonly string[],
): { added: { label: string; form: string }[]; has?: { label: string; form: string } } {
  const have = new Set(printed.map(normalizeKeyword));
  const seen = new Set<string>();
  const added: { label: string; form: string }[] = [];
  for (const raw of typed) {
    const label = raw.trim();
    const form = normalizeKeyword(label);
    if (label === "" || form === "" || seen.has(form)) continue;
    seen.add(form);
    if (have.has(form)) return { added, has: { label, form } };
    added.push({ label, form });
  }
  return { added };
}

interface Mark {
  readonly fields: readonly string[];
  readonly actor: string;
  readonly ts: string;
  readonly actionId: string;
}

/**
 * What marks a reference as typed by a person: the fields a person edited (their value differs from the
 * original), the keywords a person added, and what a typed identification of the file marked.
 */
export function typedOfReference(
  edits: readonly SourceEditRecord[],
  sourceId: string,
  manualKeyword: { readonly by: string; readonly ts: string; readonly id: string } | undefined,
  identification: TypedByPerson | undefined,
): TypedByPerson | undefined {
  const marks: Mark[] = [];
  const edited = typedBySourceEdits(edits, sourceId);
  if (edited !== undefined) marks.push(edited);
  if (manualKeyword !== undefined)
    marks.push({
      fields: ["keywords"],
      actor: manualKeyword.by,
      ts: manualKeyword.ts,
      actionId: manualKeyword.id,
    });
  if (identification !== undefined) marks.push(identification);
  const latest = [...marks].sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0))[0];
  if (latest === undefined) return undefined;
  return {
    by: "person",
    actor: latest.actor,
    ts: latest.ts,
    actionId: latest.actionId,
    // A typed identification keeps its order (title, doi); the fields a person edited follow, sorted.
    fields: [
      ...new Set([
        ...(identification?.fields ?? []),
        ...marks
          .filter((mark) => mark !== identification)
          .flatMap((mark) => [...mark.fields].sort()),
      ]),
    ] as TypedByPerson["fields"],
    resolved: false,
  };
}
