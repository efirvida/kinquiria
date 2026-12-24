/**
 * Keywords that no source declared, with who wrote them (ADR-0011 decision 4, ADR-0030 decision 10).
 *
 * A source's own keywords stay in its metadata and are never rewritten. What a person writes, or
 * what an agent proposed and a person accepted, is an append-only file of one library (the `workspace` argument is its root),
 * `<library root>/vocabulary/assertions.jsonl` (ADR-0038), so the Keywords view can count each origin apart: `extracted`
 * (the source declared it), `inferred` (accepted proposal, still marked inferred), `manual`
 * (a person wrote it). `refs` are qualified source refs; a keyword with none is a vocabulary
 * keyword with no documents yet. Nothing here is edited or deleted; undoing an accepted proposal adds a
 * line that withdraws its keyword.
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
import { IDENTITY_DIRECTORY, LibraryCatalog } from "@kinquiria/library";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { workspacePath } from "./pdf.js";

export const KEYWORD_ASSERTIONS_FILE = "vocabulary/assertions.jsonl";

export type KeywordAssertionOrigin = "manual" | "inferred";
export interface KeywordAssertion {
  readonly id: string;
  readonly origin: KeywordAssertionOrigin;
  /** The label as written. */
  readonly label: string;
  readonly form: string;
  /** Qualified refs (`<library>:<source>`), sorted, without duplicates. */
  readonly refs: readonly string[];
  /** The person who wrote it, or who accepted the proposal that made it. */
  readonly by: string;
  readonly ts: string;
  /** Inferred only: what proposed it, so it stays distinguishable from a declared keyword. */
  readonly proposedBy?: string;
  readonly procedure?: string;
  readonly model?: string;
  /** What the procedure or model was shown: "abstract", "full text". */
  readonly exposure?: string;
}

const pathOf = (workspace: string) => workspacePath(workspace, KEYWORD_ASSERTIONS_FILE);

/** The keyword `withdraws` names is no longer written: the person undid the decision that wrote it. */
interface Withdrawal {
  readonly withdraws: string;
  readonly by: string;
  readonly ts: string;
}

function lines(workspace: string): (KeywordAssertion | Withdrawal)[] {
  const path = pathOf(workspace);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as KeywordAssertion | Withdrawal); // Corrupt storage must never read as empty.
}

const kept = (all: readonly (KeywordAssertion | Withdrawal)[]): KeywordAssertion[] => {
  const gone = new Set(all.flatMap((line) => ("withdraws" in line ? [line.withdraws] : [])));
  return all.flatMap((line) => ("withdraws" in line || gone.has(line.id) ? [] : [line]));
};

/** The keywords in force. A reference joined with another one is named by the reference it is read as. */
export function listKeywordAssertions(workspace: string): KeywordAssertion[] {
  const all = kept(lines(workspace));
  if (!existsSync(join(workspace, IDENTITY_DIRECTORY))) return all;
  const catalog = LibraryCatalog.open(workspace);
  const shown = (ref: string) => {
    const at = ref.indexOf(":") + 1;
    return ref.slice(0, at) + catalog.resolve(ref.slice(at));
  };
  return all.map((one) => ({ ...one, refs: [...new Set(one.refs.map(shown))].sort() }));
}

/** The id of the next line: never one that was used, withdrawn or not. */
export function nextKeywordAssertionId(workspace: string): string {
  const highest = lines(workspace).reduce(
    (top, line) => ("withdraws" in line ? top : Math.max(top, Number(line.id.slice(3)))),
    0,
  );
  return `KA-${String(highest + 1).padStart(4, "0")}`;
}

async function locked<T>(workspace: string, work: () => T): Promise<T> {
  const lock = workspacePath(workspace, "vocabulary/assertions.lock");
  mkdirSync(join(lock, ".."), { recursive: true });
  const deadline = Date.now() + 10_000;
  let fd: number;
  for (;;) {
    try {
      fd = openSync(lock, "wx", 0o600);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (Date.now() >= deadline) throw new Error("keywords are busy; try again");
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

function checked(label: string, by: string, byName: string): { label: string; form: string } {
  if (by.trim() === "")
    throw new Error(`${byName}: a keyword needs the name of the person responsible`);
  const trimmed = typeof label === "string" ? label.trim() : "";
  const form = normalizeKeyword(trimmed);
  if (trimmed.length < 1 || trimmed.length > 120 || form === "")
    throw new Error("label must contain 1 to 120 characters after trimming");
  return { label: trimmed, form };
}

function append(
  workspace: string,
  draft: Omit<KeywordAssertion, "id" | "form" | "label" | "refs">,
  label: string,
  form: string,
  refs: readonly string[],
): Promise<KeywordAssertion> {
  return locked(workspace, () => {
    if (listKeywordAssertions(workspace).some((entry) => entry.form === form))
      throw new Error(`"${form}" is already a written keyword`);
    const assertion: KeywordAssertion = {
      id: nextKeywordAssertionId(workspace),
      ...draft,
      label,
      form,
      refs: [...new Set(refs)].sort(),
    };
    appendFileSync(pathOf(workspace), `${JSON.stringify(assertion)}\n`, { mode: 0o600 });
    return assertion;
  });
}

/** A person writes a keyword, optionally attached to sources. */
export async function recordManualKeyword(
  workspace: string,
  input: { label: string; refs: readonly string[]; by: string; ts: string },
): Promise<KeywordAssertion> {
  const { label, form } = checked(input.label, input.by, "by");
  return await append(
    workspace,
    { origin: "manual", by: input.by.trim(), ts: input.ts },
    label,
    form,
    input.refs,
  );
}

/** A person accepts what a procedure or model proposed; the keyword stays marked inferred. */
export async function recordInferredKeyword(
  workspace: string,
  input: {
    label: string;
    refs: readonly string[];
    proposedBy: string;
    procedure?: string;
    model?: string;
    exposure?: string;
    acceptedBy: string;
    ts: string;
  },
): Promise<KeywordAssertion> {
  const { label, form } = checked(input.label, input.acceptedBy, "acceptedBy");
  if (input.proposedBy.trim() === "") throw new Error("proposedBy: say what proposed the keyword");
  if ((input.procedure ?? "").trim() === "" && (input.model ?? "").trim() === "")
    throw new Error("an inferred keyword records the procedure or a model that proposed it");
  return await append(
    workspace,
    {
      origin: "inferred",
      by: input.acceptedBy.trim(),
      ts: input.ts,
      proposedBy: input.proposedBy,
      ...(input.procedure === undefined ? {} : { procedure: input.procedure }),
      ...(input.model === undefined ? {} : { model: input.model }),
      ...(input.exposure === undefined ? {} : { exposure: input.exposure }),
    },
    label,
    form,
    input.refs,
  );
}

/** A person takes back an accepted proposal: its keyword is not written any more. `origin`: inferred when absent. Nothing is erased. */
export const withdrawKeyword = (
  workspace: string,
  input: { form: string; by: string; ts: string; origin?: KeywordAssertionOrigin },
): Promise<void> =>
  locked(workspace, () => {
    const held = listKeywordAssertions(workspace).find(
      (entry) => entry.form === input.form && entry.origin === (input.origin ?? "inferred"),
    );
    if (held === undefined) return;
    const line: Withdrawal = { withdraws: held.id, by: input.by, ts: input.ts };
    appendFileSync(pathOf(workspace), `${JSON.stringify(line)}\n`, { mode: 0o600 });
  });
