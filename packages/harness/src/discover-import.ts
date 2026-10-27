/** Admission of selected discovery works through the library's ordinary, attributed path. */
import { accessSync, constants, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  admitImport,
  loadCatalogState,
  loadLibraryState,
  readLibraryManifest,
} from "@gentle-science/library";
import { DISCOVER_DIRECTORY, markImported, readWork } from "./discover-store.js";
import { assertLedgerTree, workspacePath } from "./pdf.js";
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

/** No confirmation here: the caller owns the person's acceptance gate. Pending is never imported. */
export async function importWorks(
  request: ImportWorksRequest,
): Promise<{ imported: ImportedWork[]; problems: string[] }> {
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  accessSync(root, constants.W_OK);
  accessSync(join(root, "library"), constants.W_OK);
  const libraryId = readLibraryManifest(root)?.id ?? root;
  const policyPath = workspacePath(request.workspace, "libraries.json");
  if (existsSync(policyPath)) {
    const project = JSON.parse(readFileSync(policyPath, "utf8")) as {
      policies?: Record<string, { read_only?: boolean }>;
    };
    if (project.policies?.[libraryId]?.read_only === true)
      throw new Error(`library ${libraryId} is read-only`);
  }
  assertLedgerTree(request.workspace, workspacePath(request.workspace, DISCOVER_DIRECTORY));
  const imported: ImportedWork[] = [];
  const problems: string[] = [];
  for (const key of new Set(request.keys)) {
    const work = readWork(request.workspace, key);
    if (work === undefined) {
      problems.push(`work not found: ${key}`);
      continue;
    }
    if (
      work.imported?.libraryId === libraryId ||
      work.importedTo?.some((item) => item.libraryId === libraryId)
    )
      continue;
    // Revalidate after each asynchronous admission, before any further traversal or write.
    assertLedgerTree(request.workspace, root);
    const next = loadCatalogState(root).state.imports.length + 1;
    const ts = (request.now ?? (() => new Date()))().toISOString();
    const origin = work.foundBy[0]?.runId ?? work.reachedBy?.[0]?.expansionId;
    if (origin === undefined) {
      problems.push(`work has no discovery origin: ${key}`);
      continue;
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
    if (!result.accepted) continue;
    const outcome = result.entries[0];
    if (outcome === undefined) continue;
    if (outcome.action === "pending") {
      imported.push({
        key,
        action: "pending",
        ...(outcome.pendingId === undefined ? {} : { pendingId: outcome.pendingId }),
      });
    } else if (outcome.sourceId !== undefined) {
      assertLedgerTree(request.workspace, workspacePath(request.workspace, DISCOVER_DIRECTORY));
      markImported(request.workspace, key, { libraryId, sourceId: outcome.sourceId, ts });
      imported.push({
        key,
        sourceId: outcome.sourceId,
        action: outcome.action === "admitted-new" ? "admitted" : "matched",
      });
    }
  }
  return { imported, problems };
}
