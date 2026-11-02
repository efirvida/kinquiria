/**
 * Copy a source into another library (#209, ADR-0009).
 *
 * A copy is a new source in the target, admitted through the target's own import path, so its
 * identity rules decide what a repeat does. It is never a link and never a merge: the original
 * is read and left untouched, and the new source's import carries the provenance
 * `copied from <library>:<source>`.
 */

import { ingestCslJson } from "./adapters.js";
import { admitImport, Counters, IMPORT_DIRECTORY, idsOnDisk } from "./admission.js";
import { loadCatalogState, loadLibraryState } from "./catalog.js";
import type { LibraryLocation } from "./libraries.js";
import { qualifyRef } from "./libraries.js";

export interface CopyIntoLibraryInput {
  readonly from: LibraryLocation;
  readonly to: LibraryLocation;
  readonly sourceId: string;
  readonly actor: { readonly id: string; readonly session?: string };
  readonly ts: string;
}

export interface CopyIntoLibraryOutcome {
  readonly accepted: boolean;
  /**
   * `copied`: a new source was created in the target. `reused` / `pending`: the target's identity
   * rules matched the copy to what it already holds, so nothing new was made as a source.
   */
  readonly action?: "copied" | "reused" | "pending";
  /** The source in the target library: the new one, or the one the identity rules matched. */
  readonly targetSourceId?: string;
  /** `<library>:<source>` of the original. */
  readonly copiedFrom: string;
  /** The provenance text recorded on the copy's import. */
  readonly provenance: string;
  readonly problems: readonly string[];
}

function refused(copiedFrom: string, problems: string[]): CopyIntoLibraryOutcome {
  return { accepted: false, copiedFrom, provenance: `copied from ${copiedFrom}`, problems };
}

export async function copyIntoLibrary(
  input: CopyIntoLibraryInput,
): Promise<CopyIntoLibraryOutcome> {
  const { from, to } = input;
  const copiedFrom = `${from.id}:${input.sourceId}`;
  const problems: string[] = [];
  if (from.status !== "ok" || from.root === undefined)
    problems.push(`library ${from.id} is not available`);
  if (to.status !== "ok" || to.root === undefined)
    problems.push(`target library ${to.id} is missing or not available`);
  if (to.policy?.read_only === true) problems.push(`target library ${to.id} is read-only`);
  if (from.id === to.id || (from.root !== undefined && from.root === to.root))
    problems.push("the target is the same library; a copy goes into another library");
  if (problems.length > 0) return refused(copiedFrom, problems);
  const fromRoot = from.root as string;
  const toRoot = to.root as string;

  const state = loadCatalogState(fromRoot).state;
  const source = state.sources.find((candidate) => candidate.id === input.sourceId);
  if (source === undefined)
    return refused(copiedFrom, [`source ${input.sourceId} does not exist in ${from.id}`]);
  const provenance = `copied from ${qualifyRef(from.id, input.sourceId)}`;

  const versions = state.versions.filter((version) => version.sourceId === source.id);
  const version = versions.find((candidate) => candidate.issued !== undefined) ?? versions[0];
  const authorNames = state.authorships
    .filter((authorship) => versions.some((item) => item.id === authorship.sourceVersionId))
    .filter((authorship) => authorship.role === "author")
    .sort((a, b) => a.position - b.position)
    .map((authorship) => state.authors.find((author) => author.id === authorship.authorId))
    .flatMap((author) => (author === undefined ? [] : [{ literal: author.displayName }]));
  const keywords = source.keywordLabels.flatMap((id) => {
    const label = state.keywordLabels.find((candidate) => candidate.id === id)?.label;
    return label === undefined ? [] : [label];
  });
  const id = (scheme: string) => source.externalIds.find((item) => item.scheme === scheme)?.value;
  const year = version?.issued === undefined ? undefined : Number(version.issued.slice(0, 4));
  const item = {
    type: version?.entryType ?? "document",
    title: source.title,
    ...(authorNames.length === 0 ? {} : { author: authorNames }),
    ...(year !== undefined && Number.isFinite(year) ? { issued: { "date-parts": [[year]] } } : {}),
    ...(id("doi") === undefined ? {} : { DOI: id("doi") }),
    ...(id("isbn") === undefined ? {} : { ISBN: id("isbn") }),
    ...(id("url") === undefined ? {} : { URL: id("url") }),
    ...(version?.container === undefined ? {} : { "container-title": version.container }),
    ...(version?.volume === undefined ? {} : { volume: version.volume }),
    ...(version?.pages === undefined ? {} : { page: version.pages }),
    ...(version?.publisher === undefined ? {} : { publisher: version.publisher }),
    ...(version?.abstract === undefined ? {} : { abstract: version.abstract }),
    ...(keywords.length === 0 ? {} : { keyword: keywords }),
    note: provenance,
  };
  const ingested = ingestCslJson(JSON.stringify([item]), { inputName: provenance });
  const counters = new Counters();
  counters.seed("I", idsOnDisk(toRoot, IMPORT_DIRECTORY));
  const admitted = await admitImport({
    root: toRoot,
    importId: counters.next("I"),
    format: ingested.format,
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    inputName: provenance,
    entries: ingested.entries,
    state: loadLibraryState(toRoot),
    policy: { admitWithoutIdentifier: true },
    actor: input.actor,
    ts: input.ts,
  });
  const entry = admitted.entries[0];
  if (!admitted.accepted || entry === undefined) return refused(copiedFrom, [...admitted.problems]);
  return {
    accepted: true,
    action: entry.action === "admitted-new" ? "copied" : entry.action,
    ...(entry.sourceId === undefined ? {} : { targetSourceId: entry.sourceId }),
    copiedFrom,
    provenance,
    problems: [],
  };
}
