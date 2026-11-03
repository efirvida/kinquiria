/**
 * A library's vocabulary: preferred terms (concepts) that bind keyword normal forms (ADR-0038).
 *
 * The vocabulary belongs to the library. Every function here takes the root of one library (the
 * `workspace` argument) and keeps its records in an append-only file inside it,
 * `<library root>/vocabulary/concepts.jsonl`, so a person can read it, keep it in version control and
 * see every earlier binding. Only a person approves a binding (ADR-0011): `approvedBy` is required and
 * recorded, not authenticated. A concept holds normal forms of that library's keywords; the callers
 * above this store check that, because the store does not know the library's sources. Nothing here is
 * ever edited or deleted; a split is a new line. Current state is folded from them.
 */
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { workspacePath } from "./pdf.js";

export const VOCABULARY_FILE = "vocabulary/concepts.jsonl";

interface EventBase {
  readonly ts: string;
  readonly approvedBy: string;
  readonly conceptId: string;
}
export type ConceptEvent =
  | (EventBase & {
      readonly type: "concept.bound";
      readonly preferredLabel: string;
      readonly forms: readonly string[];
    })
  | (EventBase & { readonly type: "concept.extended"; readonly forms: readonly string[] })
  | (EventBase & {
      readonly type: "concept.merged";
      readonly mergedIds: readonly string[];
      readonly forms: readonly string[];
    })
  | (EventBase & { readonly type: "concept.unbound"; readonly form: string })
  | (EventBase & {
      readonly type: "concept.renamed";
      readonly from: string;
      readonly preferredLabel: string;
    });

export interface VocabularyConcept {
  readonly id: string;
  readonly preferredLabel: string;
  /** Normal forms, sorted. */
  readonly forms: readonly string[];
  readonly createdBy: string;
  readonly createdTs: string;
  readonly history: readonly ConceptEvent[];
}

const pathOf = (workspace: string) => workspacePath(workspace, VOCABULARY_FILE);

function readEvents(workspace: string): ConceptEvent[] {
  const path = pathOf(workspace);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as ConceptEvent); // Corrupt storage must never read as empty.
}

/** Fold the log; a concept left with fewer than two forms no longer binds anything and is gone. */
export function listConcepts(workspace: string): VocabularyConcept[] {
  const concepts = new Map<
    string,
    {
      id: string;
      preferredLabel: string;
      forms: Set<string>;
      createdBy: string;
      createdTs: string;
      history: ConceptEvent[];
    }
  >();
  for (const event of readEvents(workspace)) {
    if (event.type === "concept.bound") {
      concepts.set(event.conceptId, {
        id: event.conceptId,
        preferredLabel: event.preferredLabel,
        forms: new Set(event.forms),
        createdBy: event.approvedBy,
        createdTs: event.ts,
        history: [event],
      });
      continue;
    }
    const target = concepts.get(event.conceptId);
    if (target === undefined) continue;
    target.history.push(event);
    if (event.type === "concept.extended") for (const form of event.forms) target.forms.add(form);
    else if (event.type === "concept.renamed") target.preferredLabel = event.preferredLabel;
    else if (event.type === "concept.unbound") {
      target.forms.delete(event.form);
      if (target.forms.size < 2) concepts.delete(target.id);
    } else {
      for (const id of event.mergedIds) {
        const other = concepts.get(id);
        if (other === undefined) continue;
        target.history.unshift(...other.history);
        concepts.delete(id);
      }
      for (const form of event.forms) target.forms.add(form);
    }
  }
  return [...concepts.values()].map((concept) => ({
    ...concept,
    forms: [...concept.forms].sort(),
  }));
}

export function conceptOfForm(workspace: string, form: string): VocabularyConcept | undefined {
  return listConcepts(workspace).find((concept) => concept.forms.includes(form));
}

async function locked<T>(workspace: string, work: () => T): Promise<T> {
  const lock = workspacePath(workspace, "vocabulary/concepts.lock");
  mkdirSync(join(lock, ".."), { recursive: true });
  const deadline = Date.now() + 10_000;
  let fd: number;
  for (;;) {
    try {
      fd = openSync(lock, "wx", 0o600);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (Date.now() >= deadline) throw new Error("the vocabulary is busy; try again");
      await setTimeout(10);
    }
  }
  try {
    return work();
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}

function append(workspace: string, event: ConceptEvent): void {
  appendFileSync(pathOf(workspace), `${JSON.stringify(event)}\n`, { mode: 0o600 });
}

function requireApproval(approvedBy: string): void {
  if (approvedBy.trim() === "")
    throw new Error("approvedBy: a binding needs the name of the person who approves it");
}

function nextId(workspace: string): string {
  const highest = readEvents(workspace)
    .filter((event) => event.type === "concept.bound")
    .reduce((top, event) => Math.max(top, Number(event.conceptId.slice(2))), 0);
  return `C-${String(highest + 1).padStart(4, "0")}`;
}

export interface BindFormsInput {
  /** Required to create a concept; ignored when forms join an existing one. */
  readonly preferredLabel?: string;
  /** Normal forms that are one concept. */
  readonly forms: readonly string[];
  /** Which concept stays when the forms belong to several; the others are merged into it. */
  readonly conceptId?: string;
  readonly approvedBy: string;
  readonly ts: string;
}
export interface BindFormsOutcome {
  readonly conceptId: string;
  readonly created: boolean;
  readonly replay: boolean;
}

export async function bindForms(
  workspace: string,
  input: BindFormsInput,
): Promise<BindFormsOutcome> {
  requireApproval(input.approvedBy);
  const forms = [
    ...new Set(input.forms.map((form) => form.trim()).filter((form) => form !== "")),
  ].sort();
  return await locked(workspace, () => {
    const concepts = listConcepts(workspace);
    const touched = concepts.filter((concept) =>
      concept.forms.some((form) => forms.includes(form)),
    );
    const chosen =
      input.conceptId === undefined ? undefined : concepts.find((c) => c.id === input.conceptId);
    if (input.conceptId !== undefined && chosen === undefined)
      throw new Error(`concept ${input.conceptId} does not exist`);
    const stays = chosen ?? (touched.length === 1 ? touched[0] : undefined);
    if (touched.length > 1 && chosen === undefined)
      throw new Error("these forms belong to several concepts: say which concept stays");
    if (stays === undefined) {
      const preferredLabel = (input.preferredLabel ?? "").trim();
      if (preferredLabel === "") throw new Error("preferredLabel is required to create a concept");
      if (forms.length < 2) throw new Error("a concept binds at least two forms");
      const conceptId = nextId(workspace);
      append(workspace, {
        type: "concept.bound",
        conceptId,
        preferredLabel,
        forms,
        approvedBy: input.approvedBy,
        ts: input.ts,
      });
      return { conceptId, created: true, replay: false };
    }
    const others = touched
      .filter((concept) => concept.id !== stays.id)
      .map((concept) => concept.id);
    const known = new Set(stays.forms);
    const absorbed = concepts.filter((c) => others.includes(c.id)).flatMap((c) => c.forms);
    const added = [...forms, ...absorbed].filter((form) => !known.has(form));
    if (others.length === 0 && added.length === 0)
      return { conceptId: stays.id, created: false, replay: true };
    const base = { conceptId: stays.id, approvedBy: input.approvedBy, ts: input.ts };
    if (others.length > 0)
      append(workspace, { ...base, type: "concept.merged", mergedIds: others, forms: absorbed });
    const extra = forms.filter((form) => !known.has(form) && !absorbed.includes(form));
    if (extra.length > 0) append(workspace, { ...base, type: "concept.extended", forms: extra });
    return { conceptId: stays.id, created: false, replay: false };
  });
}

/** Take one form out of its concept. The earlier binding stays in the file; this adds a line. */
export async function unbindForm(
  workspace: string,
  input: { conceptId: string; form: string; approvedBy: string; ts: string },
): Promise<void> {
  requireApproval(input.approvedBy);
  return await locked(workspace, () => {
    const concept = listConcepts(workspace).find((c) => c.id === input.conceptId);
    if (concept === undefined) throw new Error(`concept ${input.conceptId} does not exist`);
    if (!concept.forms.includes(input.form))
      throw new Error(`form "${input.form}" is not bound to concept ${input.conceptId}`);
    append(workspace, {
      type: "concept.unbound",
      conceptId: input.conceptId,
      form: input.form,
      approvedBy: input.approvedBy,
      ts: input.ts,
    });
  });
}

export async function renameConcept(
  workspace: string,
  input: { conceptId: string; preferredLabel: string; approvedBy: string; ts: string },
): Promise<void> {
  requireApproval(input.approvedBy);
  const preferredLabel = input.preferredLabel.trim();
  if (preferredLabel === "") throw new Error("preferredLabel is required");
  return await locked(workspace, () => {
    const concept = listConcepts(workspace).find((c) => c.id === input.conceptId);
    if (concept === undefined) throw new Error(`concept ${input.conceptId} does not exist`);
    append(workspace, {
      type: "concept.renamed",
      conceptId: input.conceptId,
      from: concept.preferredLabel,
      preferredLabel,
      approvedBy: input.approvedBy,
      ts: input.ts,
    });
  });
}
