/**
 * Agent access to theme taxonomies (#174). Reading and proposing need no person: a proposal is a
 * pending version that changes nothing until approved. Approving needs a person, through the
 * same confirmation dialog as the other record-changing tools.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  approveTaxonomy,
  currentTaxonomy,
  proposeTaxonomy,
  type TaxonomyOrigin,
  type TaxonomyTheme,
  type TaxonomyVersion,
  taxonomyVersions,
} from "@kinquiria/library";
import { assertLedgerTree, workspacePath } from "./pdf.js";
import { WRITE_ACTOR, type WriteContext } from "./write-tools.js";

interface Where {
  readonly workspace: string;
  readonly libraryRoot: string;
}

/** The library a request names; `reading` when nothing is written, so a tree that has not moved is not walked again. */
function libraryRoot(request: Where, reading = false): string {
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root, { reading });
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  return root;
}

export function readTaxonomies(request: Where & { readonly taxonomyId?: string }): {
  versions: readonly TaxonomyVersion[];
  current?: TaxonomyVersion;
} {
  const root = libraryRoot(request, true);
  const versions = taxonomyVersions(root, request.taxonomyId);
  const current = request.taxonomyId ? currentTaxonomy(root, request.taxonomyId) : undefined;
  return { versions, ...(current ? { current } : {}) };
}

export async function proposeTaxonomyVersion(
  request: Where & {
    readonly taxonomyId: string;
    readonly themes: readonly TaxonomyTheme[];
    readonly origin: TaxonomyOrigin;
  },
  context: { readonly now?: () => Date; readonly session?: string } = {},
): Promise<{
  status: "proposed" | "unchanged" | "rejected";
  id?: string;
  problems: readonly string[];
}> {
  const out = await proposeTaxonomy({
    root: libraryRoot(request),
    taxonomyId: request.taxonomyId,
    themes: request.themes,
    origin: request.origin,
    actor: { id: WRITE_ACTOR, ...(context.session ? { session: context.session } : {}) },
    ts: (context.now ?? (() => new Date()))().toISOString(),
  });
  return {
    status: !out.accepted ? "rejected" : out.replay ? "unchanged" : "proposed",
    ...(out.id ? { id: out.id } : {}),
    problems: out.problems,
  };
}

export async function approveTaxonomyVersion(
  request: Where & { readonly taxonomyVersionId: string },
  context: WriteContext,
): Promise<{ status: "approved" | "declined" | "rejected"; problems: readonly string[] }> {
  if (!context.ui.hasUI)
    throw new Error(
      "approving a taxonomy needs a person to confirm it; this session has no interactive user",
    );
  const root = libraryRoot(request);
  const version = taxonomyVersions(root).find((v) => v.record.id === request.taxonomyVersionId);
  if (!version)
    return {
      status: "rejected",
      problems: [`taxonomy version ${request.taxonomyVersionId} does not exist`],
    };
  const lines = version.record.themes.map(
    (t) => `  ${t.parentId ? `${t.parentId} > ` : ""}${t.id}: ${t.label}. ${t.definition}`,
  );
  const message = [
    `Approve version ${version.version} of taxonomy "${version.record.taxonomyId}" (origin: ${version.record.origin.kind}${version.record.origin.vocabulary ? `, ${version.record.origin.vocabulary}` : ""})?`,
    ...lines,
    "Classification will use this version until a newer one is approved. This is recorded with your approval.",
  ].join("\n");
  if (!(await context.ui.confirm("Approve a theme taxonomy?", message)))
    return { status: "declined", problems: [] };
  const out = await approveTaxonomy({
    root,
    taxonomyVersionId: request.taxonomyVersionId,
    approvedBy: "human:confirmed-in-session",
    actor: { id: WRITE_ACTOR, ...(context.session ? { session: context.session } : {}) },
    ts: (context.now ?? (() => new Date()))().toISOString(),
  });
  return { status: out.accepted ? "approved" : "rejected", problems: out.problems };
}
