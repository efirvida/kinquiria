/**
 * Acquire the open full text of one library source and attach it, with its extracted text.
 *
 * Reads the source's DOI or arXiv id from the library (never guesses from a title), asks lawful
 * open locations through `acquireFullText`, and attaches what came back as a new version. The
 * library records every completed attempt, including searches that find nothing.
 * Results are summaries: attempts, ids and statuses, never the bytes.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { personActorId } from "@kinquiria/core/person";
import {
  acquireFullText,
  budgeted,
  CREDENTIAL_NAMES,
  envCredentials,
  type FullTextAttempt,
  type FullTextVersion,
  fetchHttp,
  fileCredentials,
  type HttpClient,
  type LoadedProfile,
  resolveCredentials,
} from "@kinquiria/discovery";
import {
  ASSET_MEDIA_TYPE,
  attachFullText,
  describeSource,
  detectMediaType,
  type ExtractedText,
  inTurn,
  loadCatalogState,
  MAX_ASSET_BYTES,
  recordAcquisition,
  registerLegacyTextExtractor,
  registerTextExtractor,
  storeAsset,
  type TextBlock,
  type VersionKind,
} from "@kinquiria/library";
import { assertLedgerTree, pdfPagesText, workspacePath } from "./pdf.js";
import { registerPdfOcrExtractor } from "./pdf-ocr.js";
import {
  fifthPdfjsTextExtractor,
  firstPdfjsTextExtractor,
  fourthPdfjsTextExtractor,
  pdfjsTextExtractor,
  secondPdfjsTextExtractor,
  thirdPdfjsTextExtractor,
} from "./pdfjs-text.js";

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

/**
 * Register the PDF readers. `pdfjs-text@6` (Node only) reads every new PDF; its versions before and `pdf-poppler@1` stay
 * registered under their ids, not as the default, so the text assets they made can still be reproduced
 * (the last needs `pdftotext`). With them, the reader of what was read from a scan (`pdf-ocr-json@1`). A stored text names the one that made it; the search index reads it again with today's (`newerExtractorId`). Returns a function
 * that undoes them all.
 */
export function registerPdfExtractor(): () => void {
  const legacy = registerLegacyTextExtractor("application/pdf", {
    id: PDF_EXTRACTOR_ID,
    extract: extractPdfText,
  });
  const first = registerLegacyTextExtractor("application/pdf", firstPdfjsTextExtractor);
  const second = registerLegacyTextExtractor("application/pdf", secondPdfjsTextExtractor);
  const third = registerLegacyTextExtractor("application/pdf", thirdPdfjsTextExtractor);
  const fourth = registerLegacyTextExtractor("application/pdf", fourthPdfjsTextExtractor);
  const fifth = registerLegacyTextExtractor("application/pdf", fifthPdfjsTextExtractor);
  const current = registerTextExtractor("application/pdf", pdfjsTextExtractor);
  const scans = registerPdfOcrExtractor();
  return () => {
    scans();
    current();
    fifth();
    fourth();
    third();
    second();
    first();
    legacy();
  };
}

// Works are acquired in parallel (ADR-0028): the reader is registered once while any of them
// needs it, so one finishing never takes it from another still running.
let pdfUsers = 0;
let pdfRestore: (() => void) | undefined;
function holdPdfExtractor(): () => void {
  if (pdfUsers++ === 0) pdfRestore = registerPdfExtractor();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--pdfUsers === 0) {
      pdfRestore?.();
      pdfRestore = undefined;
    }
  };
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
  /** Publisher profiles in precedence order (ADR-0070); a work one matches goes to its publisher's addresses first. */
  readonly profiles?: readonly LoadedProfile[];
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
  return context.http ?? fetchHttp({ userAgent: "kinquiria research harness", timeoutMs: 60_000 });
}

export function acquisitionLibrary(request: { workspace: string; libraryRoot: string }) {
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  return { root, state: loadCatalogState(root).state };
}

/**
 * What the library calls a copy the open source declared to be of this version; a copy whose source
 * declared nothing keeps the long-standing `publication`.
 */
function versionKindOf(version: FullTextVersion | undefined): VersionKind {
  return version === "submitted"
    ? "preprint"
    : version === "accepted"
      ? "accepted-manuscript"
      : "publication";
}

/** Acquire, attach and record one source; never creates a per-source budget. */
export async function acquireSourceCore(
  request: Omit<AcquireRequest, "requestBudget">,
  context: AcquireContext & {
    readonly http: HttpClient;
    readonly signal?: AbortSignal;
    /** A page shows a robot check: the person may pass it (ADR-0028 decision 4). */
    readonly onBlocked?: (url: string) => Promise<boolean>;
  },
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
  const restore = holdPdfExtractor();
  try {
    const mailto = context.env.KINQUIRIA_MAILTO;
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
      ...(context.signal ? { signal: context.signal } : {}),
      ...(context.onBlocked ? { onBlocked: context.onBlocked } : {}),
      ...(context.profiles ? { profiles: context.profiles } : {}),
    });
    // Attaching and recording write records with ids taken from disk: one writer per library.
    return await inTurn(root, async () => {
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
        versionKind: request.versionKind ?? versionKindOf(found.asset.version),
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
    });
  } finally {
    restore();
  }
}

/** What a person may attach by hand: a full text the library can read. */
const ATTACHABLE = new Set<string>([
  ASSET_MEDIA_TYPE.pdf,
  ASSET_MEDIA_TYPE.jats,
  ASSET_MEDIA_TYPE.html,
  ASSET_MEDIA_TYPE.elsevierXml,
  ASSET_MEDIA_TYPE.tei,
]);

/**
 * Attach a file the person chose to a source (ADR-0028: when no open copy was found, or to replace
 * one). The file is accepted by its bytes, stored by content hash and attached as a new version of
 * kind `other`, a copy the person holds rather than one the library asserts; its text is extracted
 * like any other. Writes wait their turn with the other writes to the library.
 */
export async function attachLocalFile(
  request: { readonly root: string; readonly sourceId: string; readonly path: string },
  context: { readonly now?: () => Date } = {},
): Promise<{
  readonly accepted: boolean;
  readonly mediaType?: string;
  readonly textStatus: ExtractedText["status"];
  readonly problems: readonly string[];
}> {
  const size = statSync(request.path).size;
  if (size > MAX_ASSET_BYTES)
    return {
      accepted: false,
      textStatus: "not_extracted",
      problems: [`the file is larger than ${MAX_ASSET_BYTES} bytes`],
    };
  const bytes = readFileSync(request.path);
  const mediaType = detectMediaType(bytes);
  if (!ATTACHABLE.has(mediaType))
    return {
      accepted: false,
      textStatus: "not_extracted",
      problems: ["the file is not a PDF, an article XML or an HTML page"],
    };
  const now = (context.now ?? (() => new Date()))().toISOString();
  const restore = holdPdfExtractor();
  try {
    return await inTurn(request.root, async () => {
      const stored = storeAsset(request.root, bytes);
      const attached = await attachFullText({
        root: request.root,
        sourceId: request.sourceId,
        versionKind: "other",
        acquired: {
          byteHash: stored.byteHash,
          mediaType,
          bytes: stored.bytes,
          retrievedFrom: basename(request.path),
          retrievedAt: now,
        },
        actor: { id: personActorId() },
        ts: now,
      });
      return {
        accepted: attached.accepted,
        mediaType,
        textStatus: attached.text.status,
        problems: attached.problems,
      };
    });
  } finally {
    restore();
  }
}
