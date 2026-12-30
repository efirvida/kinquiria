/**
 * The state of the record and the manuscript built from it, for an agent.
 *
 * `buildRecordHandoff` is the resumable view (integrity first, then what is recorded and what has
 * never been run); `buildRecordManuscript` fills a template from the ledger and fails closed:
 * a placeholder that cannot be resolved stays visible and is reported. Both open an existing
 * ledger inside the workspace and rebuild its disposable index, nothing else.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { isReferenceId, pdfPageOf } from "@kinquiria/core";
import { buildHandoff, renderHandoffMarkdown } from "@kinquiria/ledger";
import { assetPath, LibraryCatalog } from "@kinquiria/library";
import { buildManuscript } from "@kinquiria/writing";
import { referenceNotes } from "./note-files.js";
import { workspacePath } from "./pdf.js";
import { firstPageOf, type PdfEdges, pdfEdges, printedOfPdf, saysPage } from "./printed-page.js";
import { openLedger } from "./write-tools.js";

export const HANDOFF_TEXT_LIMIT = 30_000;
const TEMPLATE_LIMIT = 1024 * 1024;

export interface HandoffRequest {
  readonly workspace: string;
  readonly ledgerRoot: string;
  /** A library directory that holds `sources/<id>.json`, if the handoff should name sources. */
  readonly libraryRoot?: string;
  readonly maxChars?: number;
}

export async function buildRecordHandoff(
  request: HandoffRequest,
): Promise<{ integrityOk: boolean; markdown: string; truncated: boolean }> {
  const ledger = openLedger(request.workspace, request.ledgerRoot);
  const library =
    request.libraryRoot === undefined
      ? undefined
      : workspacePath(request.workspace, request.libraryRoot);
  const handoff = await buildHandoff(ledger, library === undefined ? {} : { libraryRoot: library });
  const full = renderHandoffMarkdown(handoff);
  const limit = Math.min(request.maxChars ?? HANDOFF_TEXT_LIMIT, HANDOFF_TEXT_LIMIT);
  const truncated = full.length > limit;
  return {
    integrityOk: handoff.integrity.ok,
    markdown: truncated
      ? `${full.slice(0, limit)}\n\n[truncated: ${full.length - limit} more characters; the complete handoff is built by \`research handoff\`]`
      : full,
    truncated,
  };
}

export interface ManuscriptRequest {
  readonly workspace: string;
  readonly ledgerRoot: string;
  readonly templatePath: string;
  readonly outDir: string;
  readonly libraryRoot?: string;
  readonly artifactRoot?: string;
}

/** What the pages of the passages that a template cites print as their numbers, by the id of the passage. */
async function printedInTemplate(
  template: string,
  noteOf: ReturnType<typeof referenceNotes>,
  library: string,
): Promise<ReadonlyMap<string, string | null>> {
  const said = new Map<string, string | null>();
  /** What was read of each PDF: a template cites many passages of one. */
  const read = new Map<string, PdfEdges>();
  const { versions } = LibraryCatalog.open(library).state;
  for (const [, id = ""] of template.matchAll(/\{\{cite:\s*([^{}]+?)\s*\}\}/g)) {
    const reference = isReferenceId(id) ? noteOf(id)?.reference : undefined;
    if (reference?.type !== "source-passage" || said.has(id)) continue;
    const { target, locator } = reference.anchor;
    const page = pdfPageOf(locator.selectors);
    const source = target.source?.split(":").pop();
    if (page === undefined || source === undefined) continue;
    try {
      const work = versions.find((one) => one.sourceId === source && one.pages !== undefined);
      const before = read.get(locator.assetId);
      const edges =
        before && saysPage(before, page)
          ? before
          : await pdfEdges(readFileSync(assetPath(library, locator.assetId)), [page], before);
      read.set(locator.assetId, edges);
      const found = printedOfPdf(edges, page, firstPageOf(work?.pages));
      if (found !== undefined) said.set(id, found);
    } catch {
      // The PDF is not here, or it cannot be read: the place of the page is said.
    }
  }
  return said;
}

export async function buildRecordManuscript(request: ManuscriptRequest): Promise<{
  ok: boolean;
  problems: readonly { placeholder: string; code: string; detail: string }[];
  files: readonly string[];
}> {
  const ledger = openLedger(request.workspace, request.ledgerRoot);
  const templateFile = workspacePath(request.workspace, request.templatePath);
  const outDir = workspacePath(request.workspace, request.outDir);
  const library =
    request.libraryRoot === undefined
      ? undefined
      : workspacePath(request.workspace, request.libraryRoot);
  const artifacts =
    request.artifactRoot === undefined
      ? undefined
      : workspacePath(request.workspace, request.artifactRoot);
  if (statSync(templateFile).size > TEMPLATE_LIMIT) throw new Error("template is too large");
  const projectDir = workspacePath(request.workspace, ".");
  const template = readFileSync(templateFile, "utf8");
  const noteOf = referenceNotes(
    projectDir,
    library === undefined ? [] : [{ id: "", root: library }],
  );
  const printed =
    library === undefined ? undefined : await printedInTemplate(template, noteOf, library);
  const built = await buildManuscript(ledger, template, {
    outDir,
    references: {
      projectDir,
      noteOf,
      ...(printed === undefined ? {} : { printedPage: ({ id }) => printed.get(id) }),
    },
    ...(library === undefined ? {} : { libraryRoot: library }),
    ...(artifacts === undefined ? {} : { artifactRoot: artifacts }),
  });
  const files = ["manuscript.md", "build-manifest.json", "refs.bib"].filter((name) =>
    existsSync(join(outDir, name)),
  );
  return {
    ok: built.ok,
    problems: built.problems.map((problem) => ({
      placeholder: problem.placeholder,
      code: problem.code,
      detail: problem.detail,
    })),
    files: files.map((name) => relative(outDir, join(outDir, name))),
  };
}
