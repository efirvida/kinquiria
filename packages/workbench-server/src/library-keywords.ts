/** The keywords of one library: what its sources print and what a person wrote or accepted for it (ADR-0038). */
import { appendFileSync, closeSync, mkdirSync, openSync, unlinkSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  KEYWORD_ASSERTIONS_FILE,
  type KeywordAssertion,
  listKeywordAssertions,
  nextKeywordAssertionId,
  workspacePath,
} from "@kinquiria/harness";
import { normalizeKeyword, withManualKeywords } from "@kinquiria/library/keywords";
import { refusal } from "./errors.js";
import type { LibraryScope } from "./library-scope.js";
import type { Methods } from "./protocol.js";

const PAGE = 500;
const MAX_SOURCES = 50_000;

export type Sources = (
  params: Methods["library.sources"]["params"],
) => Methods["library.sources"]["result"];

/** Every normal form that is a keyword of this library. */
export function keywordFormsOf(sources: Sources, scope: LibraryScope): Set<string> {
  const forms = new Set<string>();
  let offset = 0;
  for (;;) {
    const page = sources({ libraryId: scope.id, includeKeywords: true, offset, limit: PAGE });
    for (const row of page.rows)
      for (const label of row.keywords ?? []) {
        const form = normalizeKeyword(label);
        if (form !== "") forms.add(form);
      }
    offset += page.rows.length;
    if (page.rows.length === 0 || offset >= page.total) break;
    if (offset >= MAX_SOURCES)
      throw new Error("this library has more sources than its keywords can be read from");
  }
  for (const assertion of listKeywordAssertions(scope.root)) forms.add(assertion.form);
  return forms;
}

/** A preferred term groups keywords of its own library only. */
export function requireOwnKeywords(
  sources: Sources,
  scope: LibraryScope,
  forms: readonly string[],
): void {
  const own = keywordFormsOf(sources, scope);
  const foreign = [...new Set(forms)].filter((form) => !own.has(form));
  if (foreign.length > 0)
    throw foreign.length === 1
      ? refusal("keyword_not_in_library", `"{form}" is not a keyword of library {id}`, {
          form: String(foreign[0]),
          id: scope.id,
        })
      : refusal("keyword_not_in_library", "{forms} are not keywords of library {id}", {
          forms: foreign.map((form) => `"${form}"`).join(", "),
          id: scope.id,
        });
}

/**
 * A person attaches a keyword the library already holds to one reference (ADR-0057 decision 9, amended
 * 2026-11-02). It is one more append-only `manual` line of `vocabulary/assertions.jsonl`, in the same format
 * and under the same lock as `recordManualKeyword`; the file may hold several lines of one normal form, each
 * with its own references, and every reader folds them by normal form.
 */
export async function attachExistingKeyword(
  root: string,
  input: { label: string; form: string; ref: string; by: string; ts: string },
): Promise<KeywordAssertion> {
  const lock = workspacePath(root, "vocabulary/assertions.lock");
  mkdirSync(dirname(lock), { recursive: true });
  const deadline = Date.now() + 10_000;
  let fd: number;
  for (;;) {
    try {
      fd = openSync(lock, "wx", 0o600);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (Date.now() >= deadline) throw new Error("keywords are busy; try again");
      await sleep(10);
    }
  }
  try {
    const assertion: KeywordAssertion = {
      id: nextKeywordAssertionId(root),
      origin: "manual",
      by: input.by.trim(),
      ts: input.ts,
      label: input.label,
      form: input.form,
      refs: [input.ref],
    };
    appendFileSync(workspacePath(root, KEYWORD_ASSERTIONS_FILE), `${JSON.stringify(assertion)}\n`, {
      mode: 0o600,
    });
    return assertion;
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}

/**
 * The catalogue a reader counts keywords from: the declared labels plus the manual keywords of this library
 * that name its references, new or attached (ADR-0057). Inferred keywords stay out; they are proposals.
 */
export function withLibraryManualKeywords<T extends Parameters<typeof withManualKeywords>[0]>(
  state: T,
  libraryId: string,
  root: string,
): T {
  const prefix = `${libraryId}:`;
  return withManualKeywords(
    state,
    listKeywordAssertions(root)
      .filter((assertion) => assertion.origin === "manual")
      .map((assertion) => ({
        label: assertion.label,
        sourceIds: assertion.refs
          .filter((ref) => ref.startsWith(prefix))
          .map((ref) => ref.slice(prefix.length)),
      })),
  );
}
