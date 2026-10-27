/**
 * Acquire the open full text of one library source and attach it, with its extracted text.
 *
 * Reads the source's DOI or arXiv id from the library (never guesses from a title), asks lawful
 * open locations through `acquireFullText`, and attaches what came back as a new version. The
 * library records every completed attempt, including searches that find nothing.
 * Results are summaries: attempts, ids and statuses, never the bytes.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  acquireFullText,
  budgeted,
  CREDENTIAL_NAMES,
  envCredentials,
  type FullTextAttempt,
  fetchHttp,
  fileCredentials,
  type HttpClient,
  resolveCredentials,
} from "@gentle-science/discovery";
import {
  attachFullText,
  describeSource,
  type ExtractedText,
  loadCatalogState,
  recordAcquisition,
  registerTextExtractor,
  type TextBlock,
  type VersionKind,
} from "@gentle-science/library";
import { assertLedgerTree, pdfPagesText, workspacePath } from "./pdf.js";

const SEPARATOR = "\n\n";

export const PDF_EXTRACTOR_ID = "pdf-poppler@1";

/** Text of a whole PDF as page blocks, or why none could be read. */
export async function extractPdfText(
  data: Buffer,
): Promise<{ text: string; blocks: readonly TextBlock[] } | { reason: string }> {
  let pages: Awaited<ReturnType<typeof pdfPagesText>>["pages"];
  try {
    pages = (await pdfPagesText(data)).pages;
  } catch (error) {
    return { reason: (error as Error).message };
  }
  const blocks: TextBlock[] = [];
  let text = "";
  for (const { page, text: raw } of pages) {
    const body = raw.replace(/\f/g, "").trim();
    if (body === "") continue;
    if (text !== "") text += SEPARATOR;
    const start = text.length;
    text += body;
    blocks.push({ kind: "page", section: `page ${page}`, text: body, start, end: text.length });
  }
  if (blocks.length === 0)
    return { reason: "the PDF has no extractable text (a scan would need OCR)" };
  return { text, blocks };
}

/** Register the PDF reader for `application/pdf`. Returns a function that undoes it. */
export function registerPdfExtractor(): () => void {
  return registerTextExtractor("application/pdf", {
    id: PDF_EXTRACTOR_ID,
    extract: extractPdfText,
  });
}

export interface AcquireRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly sourceId: string;
  readonly versionKind?: VersionKind;
  /** Most HTTP requests the whole acquisition may make, 1 to 30. */
  readonly requestBudget: number;
}

export interface AcquireContext {
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Where stored provider keys live; the environment takes precedence. */
  readonly credentialsPath?: string;
  readonly http?: HttpClient;
  readonly now?: () => Date;
}

export interface AcquireResult {
  readonly status: "attached" | "not_found" | "budget_exhausted" | "rejected";
  readonly sourceId: string;
  readonly attempts: readonly FullTextAttempt[];
  readonly versionId?: string;
  readonly assetIds?: readonly string[];
  readonly text: Pick<ExtractedText, "status"> & {
    extractor?: string;
    blocks?: number;
    reason?: string;
  };
  readonly problems: readonly string[];
}

export async function acquireForSource(
  request: AcquireRequest,
  context: AcquireContext,
): Promise<AcquireResult> {
  if (
    !Number.isInteger(request.requestBudget) ||
    request.requestBudget < 1 ||
    request.requestBudget > 30
  ) {
    throw new Error("requestBudget must be an integer from 1 to 30");
  }
  return acquireSourceCore(request, {
    ...context,
    http: budgeted(acquisitionHttp(context), request.requestBudget),
  });
}

/** A batch supplies its one already-budgeted client here. */
export function acquisitionHttp(context: AcquireContext): HttpClient {
  // A full text can be tens of megabytes from a slow server: a minute, not the default 20 s.
  return (
    context.http ?? fetchHttp({ userAgent: "gentle-science research harness", timeoutMs: 60_000 })
  );
}

export function acquisitionLibrary(request: { workspace: string; libraryRoot: string }) {
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  return { root, state: loadCatalogState(root).state };
}

/** Acquire, attach and record one source; never creates a per-source budget. */
export async function acquireSourceCore(
  request: Omit<AcquireRequest, "requestBudget">,
  context: AcquireContext & { readonly http: HttpClient },
): Promise<AcquireResult> {
  const { root, state } = acquisitionLibrary(request);
  const source = state.sources.find((candidate) => candidate.id === request.sourceId);
  if (source === undefined) throw new Error(`source ${request.sourceId} does not exist`);
  const idOf = (scheme: string) =>
    source.externalIds.find((assertion) => assertion.scheme === scheme)?.value;
  const doi = idOf("doi");
  const arxiv = idOf("arxiv");
  if (doi === undefined && arxiv === undefined) {
    throw new Error(
      `source ${request.sourceId} has no DOI or arXiv id: full text is not looked up by title`,
    );
  }

  const now = context.now ?? (() => new Date());
  const restore = registerPdfExtractor();
  try {
    const mailto = context.env.GENTLE_SCIENCE_MAILTO;
    const found = await acquireFullText({
      candidate: {
        ...(doi ? { doi } : {}),
        ...(arxiv ? { arxiv } : {}),
        pdfUrls: describeSource(state.descriptors, request.sourceId).pdfUrls.map(({ url }) => url),
      },
      libraryRoot: root,
      http: context.http,
      ...(mailto ? { contactEmail: mailto } : {}),
      credentials: resolveCredentials(
        [
          { label: "environment", store: envCredentials(context.env) },
          ...(context.credentialsPath === undefined
            ? []
            : [{ label: "file", store: fileCredentials(context.credentialsPath) }]),
        ],
        CREDENTIAL_NAMES,
      ).values,
      now,
    });
    const remember = async (result: AcquireResult): Promise<AcquireResult> => {
      const recorded = await recordAcquisition({
        root,
        sourceId: request.sourceId,
        ts: now().toISOString(),
        status:
          result.status === "attached"
            ? "stored"
            : result.status === "rejected"
              ? "error"
              : result.status,
        attempts: result.attempts,
        ...(result.versionId ? { versionId: result.versionId } : {}),
        ...(result.assetIds ? { assetIds: result.assetIds } : {}),
        actor: { id: "harness:acquire" },
      });
      if (!recorded.accepted) throw new Error(recorded.problems.join("; "));
      return result;
    };
    // recordAcquisition strips request queries; batch results expose only the count.
    const attempts = found.attempts;
    if (found.asset === undefined) {
      return await remember({
        status: found.status === "budget_exhausted" ? "budget_exhausted" : "not_found",
        sourceId: request.sourceId,
        attempts,
        text: { status: "not_extracted", reason: "no full text was acquired" },
        problems: [],
      });
    }
    const attached = await attachFullText({
      root,
      sourceId: request.sourceId,
      versionKind: request.versionKind ?? "publication",
      acquired: found.asset,
      ...(found.companions ? { companions: found.companions } : {}),
      actor: { id: "harness:acquire" },
      ts: now().toISOString(),
    });
    const text =
      attached.text.status === "extracted"
        ? {
            status: "extracted" as const,
            extractor: attached.text.extractor,
            blocks: attached.text.blocks.length,
          }
        : { status: "not_extracted" as const, reason: attached.text.reason };
    return await remember({
      status: attached.accepted ? "attached" : "rejected",
      sourceId: request.sourceId,
      attempts,
      ...(attached.versionId ? { versionId: attached.versionId } : {}),
      ...(attached.assetIds ? { assetIds: attached.assetIds } : {}),
      text,
      problems: attached.problems,
    });
  } finally {
    restore();
  }
}
