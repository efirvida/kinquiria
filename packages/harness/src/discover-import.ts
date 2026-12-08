/** Admission of selected discovery works through the library's ordinary, attributed path. */
import { accessSync, constants, existsSync } from "node:fs";
import { join } from "node:path";
import {
  admitImport,
  loadCatalogState,
  loadLibraryState,
  readLibraryManifest,
} from "@kinquiria/library";
import { DISCOVER_DIRECTORY, markImported, readWork } from "./discover-store.js";
import { assertLedgerTree, workspacePath } from "./pdf.js";
import { readProjectLibraries } from "./project-libraries.js";
import { WRITE_ACTOR } from "./write-tools.js";

export interface ImportWorksRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly keys: readonly string[];
  readonly now?: () => Date;
  readonly actor?: string;
}
export interface ImportedWork {
  readonly key: string;
  readonly sourceId?: string;
  readonly action: "admitted" | "matched" | "pending";
  readonly pendingId?: string;
}

/** One entry per requested work, in order, with the outcomes `imported` leaves out. */
export interface ImportOutcome {
  readonly key: string;
  readonly action: ImportedWork["action"] | "already_in_library" | "failed";
  readonly sourceId?: string;
  readonly pendingId?: string;
  /** Why a work `failed`. */
  readonly reason?: string;
}

/** No confirmation here: the caller owns the person's acceptance gate. Pending is never imported. */
export async function importWorks(
  request: ImportWorksRequest,
): Promise<{ imported: ImportedWork[]; problems: string[]; outcomes?: ImportOutcome[] }> {
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  accessSync(root, constants.W_OK);
  accessSync(join(root, "library"), constants.W_OK);
  const libraryId = readLibraryManifest(root)?.id ?? root;
  const project = readProjectLibraries({ projectDir: request.workspace });
  if (project.libraries?.find((library) => library.id === libraryId)?.read_only === true)
    throw new Error(`library ${libraryId} is read-only`);
  assertLedgerTree(request.workspace, workspacePath(request.workspace, DISCOVER_DIRECTORY));
  const imported: ImportedWork[] = [];
  const problems: string[] = [];
  const outcomes: ImportOutcome[] = [];
  for (const key of new Set(request.keys)) {
    try {
      await importOne(key);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      problems.push(`${key}: ${reason}`);
      outcomes.push({ key, action: "failed", reason });
    }
  }
  return { imported, problems, ...(outcomes.length > 0 ? { outcomes } : {}) };

  async function importOne(key: string): Promise<void> {
    const work = readWork(request.workspace, key);
    if (work === undefined) {
      problems.push(`work not found: ${key}`);
      outcomes.push({ key, action: "failed", reason: "work not found" });
      return;
    }
    const prior = [work.imported, ...(work.importedTo ?? [])].find(
      (item) => item?.libraryId === libraryId,
    );
    if (prior !== undefined) {
      outcomes.push({ key, action: "already_in_library", sourceId: prior.sourceId });
      return;
    }
    // Revalidate after each asynchronous admission, before any further traversal or write.
    assertLedgerTree(request.workspace, root);
    const next = loadCatalogState(root).state.imports.length + 1;
    const ts = (request.now ?? (() => new Date()))().toISOString();
    const origin = work.foundBy[0]?.runId ?? work.reachedBy?.[0]?.expansionId;
    if (origin === undefined) {
      problems.push(`work has no discovery origin: ${key}`);
      outcomes.push({ key, action: "failed", reason: "work has no discovery origin" });
      return;
    }
    const result = await admitImport({
      root,
      importId: `I-${String(next).padStart(4, "0")}`,
      inputName: `discover:${origin}`,
      entries: [{ ...work.entry, fields: work.fields ?? work.entry.fields }],
      format: work.format,
      adapterVersion: work.adapterVersion,
      payloadHash: work.payloadHash,
      provider: work.provider,
      state: loadLibraryState(root),
      actor: { id: request.actor ?? WRITE_ACTOR },
      ts,
    });
    problems.push(...result.problems.map((problem) => `${key}: ${problem}`));
    if (!result.accepted) {
      outcomes.push({
        key,
        action: "failed",
        reason: result.problems.join("; ") || "the library did not accept the import",
      });
      return;
    }
    const outcome = result.entries[0];
    if (outcome === undefined) return;
    if (outcome.action === "pending") {
      imported.push({
        key,
        action: "pending",
        ...(outcome.pendingId === undefined ? {} : { pendingId: outcome.pendingId }),
      });
      outcomes.push({
        key,
        action: "pending",
        ...(outcome.pendingId === undefined ? {} : { pendingId: outcome.pendingId }),
      });
    } else if (outcome.sourceId !== undefined) {
      assertLedgerTree(request.workspace, workspacePath(request.workspace, DISCOVER_DIRECTORY));
      markImported(request.workspace, key, { libraryId, sourceId: outcome.sourceId, ts });
      const action = outcome.action === "admitted-new" ? "admitted" : "matched";
      imported.push({ key, sourceId: outcome.sourceId, action });
      outcomes.push({ key, sourceId: outcome.sourceId, action });
    }
  }
}
