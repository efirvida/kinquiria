/**
 * Joining two references of one library that are one work, and splitting them again (ADR-0005, amendment of
 * 2026-12-24). The decision is an identity event of the library; nothing it touches is rewritten
 * (`packages/library/src/merges.ts` says how it is read).
 */
import {
  ASSET_MEDIA_TYPE,
  type CatalogState,
  differingFields,
  LibraryCatalog,
  parseQualifiedRef,
  qualifyRef,
  recordIdentityDecision,
  type SourceEditField,
  sourceFieldsInForce,
} from "@kinquiria/library";
import { type Libraries, writableLibrary } from "./background-pass.js";
import { InvalidParams, MethodError, refusal } from "./errors.js";
import { notesOfReference } from "./library-exclude.js";
import type { Methods } from "./methods.js";

const text = (value: string | readonly string[] | undefined): string | undefined =>
  typeof value === "string" ? value : undefined;

export function createMergeService(options: {
  readonly projectDir: string;
  readonly libraries: Libraries;
  /** The ids of the claims whose evidence names this very record of the library at `root`. */
  claimsNaming(root: string, sourceId: string): Promise<readonly string[]>;
  /** Called before the ids of two references become one: what is kept by id is written down first. */
  before(): void;
  readonly person: () => string;
  readonly now: () => Date;
  changed(libraryId: string): void;
}) {
  function pair(qualifiedRef: string, otherRef: string) {
    const [mine, theirs] = [parseQualifiedRef(qualifiedRef), parseQualifiedRef(otherRef)];
    if (mine.libraryId !== theirs.libraryId)
      throw refusal(
        "rejected",
        "only two references of one library can be merged; copy one of them into the library of the other first",
      );
    const library = writableLibrary(options.libraries, mine.libraryId);
    const catalog = LibraryCatalog.open(library.root);
    const [subject, other] = [catalog.source(mine.sourceId), catalog.source(theirs.sourceId)];
    for (const [found, ref] of [
      [subject, qualifiedRef],
      [other, otherRef],
    ] as const)
      if (found === undefined)
        throw refusal("not_found", "unknown source: {qualifiedRef}", { qualifiedRef: ref });
    if (subject === undefined || other === undefined || subject.id === other.id)
      throw new InvalidParams("params.otherRef: a reference cannot be merged with itself");
    return { library, catalog, subject, other };
  }

  /** The last join of a reference, and the ids of the two records a split gives back. */
  function joined(qualifiedRef: string) {
    const { libraryId, sourceId } = parseQualifiedRef(qualifiedRef);
    const library = writableLibrary(options.libraries, libraryId);
    const catalog = LibraryCatalog.open(library.root);
    if (catalog.source(sourceId) === undefined)
      throw refusal("not_found", "unknown source: {qualifiedRef}", { qualifiedRef });
    const subject = catalog.resolve(sourceId);
    const last = catalog.joinsOf(sourceId).findLast(({ to }) => to === subject);
    if (last === undefined) throw refusal("rejected", "this reference is not made of two records");
    return { library, catalog, subject, last };
  }

  return {
    async preview({
      qualifiedRef,
      otherRef,
    }: Methods["library.merge.preview"]["params"]): Promise<
      Methods["library.merge.preview"]["result"]
    > {
      const { library, catalog, subject, other } = pair(qualifiedRef, otherRef);
      const claims = await Promise.all(
        catalog.idsOf(other.id).map((id) => options.claimsNaming(library.root, id)),
      );
      return {
        differ: differingFields(catalog.state, [subject.id, other.id]).map(
          ({ field, values: [mine, theirs] }) => ({ field, mine, theirs }),
        ),
        claims: [...new Set(claims.flat())].sort(),
      };
    },

    async merge({
      qualifiedRef,
      otherRef,
      keep,
    }: Methods["library.merge"]["params"]): Promise<Methods["library.merge"]["result"]> {
      const { library, catalog, subject, other } = pair(qualifiedRef, otherRef);
      options.before();
      const kept = Object.fromEntries(
        (keep as readonly SourceEditField[]).map((field) => [field, other.id]),
      );
      const done = await recordIdentityDecision({
        root: library.root,
        kind: "merge",
        subjectSourceId: subject.id,
        otherSourceIds: [other.id],
        reason: "a person said that both are one work",
        kept,
        // Joined, split and joined again are three acts, not a retry of the first.
        note: `after ${catalog.state.identityEvents.at(-1)?.id ?? "no other decision"}`,
        actor: { id: options.person() },
        ts: options.now().toISOString(),
      });
      if (!done.accepted) throw new MethodError("rejected", done.problems.join("; "));
      options.changed(library.id);
      return { qualifiedRef: qualifyRef(library.id, subject.id) };
    },

    splitPreview({
      qualifiedRef,
    }: Methods["library.split.preview"]["params"]): Methods["library.split.preview"]["result"] {
      const { library, catalog, subject, last } = joined(qualifiedRef);
      const apart = LibraryCatalog.without(library.root, last.event.id);
      const record = (id: string) => {
        const { state } = apart;
        const fields = sourceFieldsInForce(state, id);
        const refs = apart.idsOf(id).map((one) => qualifyRef(library.id, one));
        const [year, venue, kind] = [
          text(fields.year),
          text(fields.container),
          state.sources.find((source) => source.id === id)?.workKind,
        ];
        return {
          qualifiedRef: qualifyRef(library.id, id),
          title: text(fields.title) ?? id,
          files: pdfsOf(state, id),
          notes: notesOfReference(options.projectDir, refs, library.root).filter(
            ({ created }) => created >= last.event.ts,
          ).length,
          ...(year === undefined ? {} : { year }),
          ...(venue === undefined ? {} : { venue }),
          ...(kind === undefined ? {} : { kind }),
        };
      };
      return { at: last.event.ts, records: [record(catalog.resolve(subject)), record(last.from)] };
    },

    async split({
      qualifiedRef,
    }: Methods["library.split"]["params"]): Promise<Methods["library.split"]["result"]> {
      const { library, subject, last } = joined(qualifiedRef);
      const done = await recordIdentityDecision({
        root: library.root,
        kind: "split",
        subjectSourceId: subject,
        otherSourceIds: [last.from],
        reason: "a person said that they are two works",
        note: `reverses ${last.event.id}`,
        actor: { id: options.person() },
        ts: options.now().toISOString(),
      });
      if (!done.accepted) throw new MethodError("rejected", done.problems.join("; "));
      options.changed(library.id);
      return {
        qualifiedRef: qualifyRef(library.id, subject),
        otherRef: qualifyRef(library.id, last.from),
      };
    },
  };
}

/** How many PDFs a source holds. */
function pdfsOf(state: Pick<CatalogState, "versions" | "assets">, sourceId: string): number {
  const versions = new Set(state.versions.flatMap((v) => (v.sourceId === sourceId ? [v.id] : [])));
  return state.assets.filter(
    (asset) =>
      versions.has(asset.sourceVersionId) &&
      asset.derivedFrom === undefined &&
      asset.mediaType === ASSET_MEDIA_TYPE.pdf,
  ).length;
}
