/**
 * The agent's tool for open problems (ADR-0017 decision 6): what a source says is not known, or what a later source does
 * about a problem, each with its exact words. The words are looked for in the PDF before anything is written, and what
 * is written is a proposal: only a person keeps it.
 */
import { PDF_FRAGMENT_SPEC } from "@kinquiria/core";
import {
  type NewProblemLink,
  nextProblemId,
  type ProblemRelation,
  problemIds,
  proposeProblem,
} from "@kinquiria/ledger";
import { assetPath, LibraryCatalog, originalAsset } from "@kinquiria/library";
import { checkPassage } from "./passage-check.js";
import { assertLedgerTree, workspacePath } from "./pdf.js";
import { assertLibraryWritable } from "./project-libraries.js";

export interface ProblemProposalInput {
  readonly workspace: string;
  readonly libraryRoot: string;
  /** The problem the words are about, when it is one of the project; without it, a new one with `text` and `scope`. */
  readonly problem?: string;
  readonly text?: string;
  readonly scope?: string;
  /** The id of the theme that was asked about. */
  readonly theme?: string;
  readonly works: readonly {
    readonly sourceId: string;
    readonly relation: ProblemRelation;
    readonly page: number;
    readonly quote: string;
  }[];
}

/** What says that no condition is given: a scope is asked for, and never made up. */
export const NO_SCOPE = "Not stated in the source";

export async function proposeProblemInLibrary(
  request: ProblemProposalInput,
  context: { readonly model?: string | undefined; readonly now?: () => Date } = {},
): Promise<{ readonly id: string }> {
  const model = context.model?.trim() ?? "";
  if (model === "") throw new Error("model: this session does not know which model is working");
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  assertLibraryWritable(request.workspace, root);
  const catalog = LibraryCatalog.open(root);
  const links = request.works.map(({ sourceId, relation, page, quote }): NewProblemLink => {
    // The searches name a source with its library: "thesis:S-0001".
    const id = catalog.resolve(sourceId.slice(sourceId.lastIndexOf(":") + 1));
    const asset = catalog.source(id) === undefined ? undefined : originalAsset(catalog, id);
    if (asset === undefined || asset.mediaType !== "application/pdf")
      throw new Error(`${sourceId} has no PDF in this library, so its words cannot be looked for`);
    return {
      relation,
      target: { kind: "source", id },
      locator: {
        assetId: asset.byteHash,
        selectors: [
          { type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: `page=${page}` },
          { type: "TextQuoteSelector", exact: quote },
        ],
      },
    };
  });
  const known = request.problem !== undefined;
  const id = request.problem ?? nextProblemId(await problemIds(root));
  await proposeProblem(
    root,
    id,
    known
      ? undefined
      : {
          text: request.text ?? "",
          scope: request.scope?.trim() || NO_SCOPE,
          ...(request.theme === undefined ? {} : { themes: [request.theme] }),
        },
    links,
    async (link) => {
      const { assetId } = link.link.locator as NewProblemLink["locator"];
      const check = await checkPassage(assetPath(root, assetId), link);
      if (check === undefined) throw new Error("the PDF of that source is not in the library");
      return check;
    },
    { actor: `agent:${model}`, now: (context.now ?? (() => new Date()))() },
  );
  return { id };
}
