import {
  discardInboxDocument,
  exclusionsInForce,
  type InboxExclusion,
  type InboxRecord,
  type IngestedFields,
  inboxEffectiveFields,
  inboxRecord,
  inboxRecords,
  LibraryCatalog,
  type LibraryLocation,
  loadCatalogState,
  loadLibraryState,
  nextExclusionId,
  qualifyRef,
  recordExcludedDocument,
  recordExclusion,
  recordInboxPromotion,
  recordSourceEdit,
  SOURCE_EDIT_FIELDS,
  sourceFieldsInForce,
  sourceView,
} from "@kinquiria/library";
import { domainAsync, InvalidParams, refusal } from "./errors.js";
import {
  alreadyBelongs,
  IDENTIFIER_SCHEMES,
  type IdentifierHolder,
  identifierKey,
  type LibraryServiceOptions,
  refused,
  usable,
} from "./library-common.js";
import { planChanges } from "./library-edit.js";
import {
  dependantsOf,
  describeDependants,
  hasLedgerDependants,
  recordedAssetHashes,
  removeSourceBytes,
  sourcePdf,
} from "./library-exclude.js";
import type { LibraryShelves } from "./library-shelves.js";
import type { Methods } from "./methods.js";

/** What leaves a library, and how it comes back. */
export function createLibraryRemoval(options: LibraryServiceOptions, shelves: LibraryShelves) {
  const { editable, find, person, refuseReadOnly, workspace } = shelves;
  /**
   * Take a reference out of the reading view (ADR-0058). The waiting document is written first, so a failure
   * between the two writes leaves a document and a reference in the library, never a reference nobody lists.
   */
  async function excludeSource(qualifiedRef: string, reason: string | undefined) {
    const { opened, source } = editable(qualifiedRef);
    const { location, catalog } = opened;
    refuseReadOnly(location, "leave it");
    const dependants = await dependantsOf(workspace, location.root, source.id, location.id);
    const keywords = sourceView(catalog, location.id, source).keywords;
    const fields = {
      ...sourceFieldsInForce(catalog.state, source.id),
      ...(keywords.length === 0 ? {} : { keywords: [...keywords] }),
    } as unknown as IngestedFields;
    const pdf = sourcePdf(location.root, catalog.state, source.id);
    const ts = options.now().toISOString();
    const exclusionId = nextExclusionId(location.root);
    const why = reason?.trim();
    const document = recordExcludedDocument(workspace, {
      format: pdf === undefined ? "csl-json" : "pdf",
      source: qualifiedRef,
      libraryId: location.id,
      fields,
      ...(pdf === undefined ? {} : { bytes: pdf }),
      excludedFrom: {
        libraryId: location.id,
        sourceId: source.id,
        exclusionId,
        by: person,
        ts,
        ...(why === undefined || why === "" ? {} : { reason: why }),
      },
    });
    const written = await recordExclusion(location.root, {
      id: exclusionId,
      sourceId: source.id,
      op: "exclude",
      actor: { id: person },
      ts,
      ...(why === undefined || why === "" ? {} : { reason: why }),
      inboxId: document.id,
    });
    if (!written.accepted) {
      discardInboxDocument(workspace, document.id, person, ts);
      throw refused(written.problems, refusal("rejected", "the exclusion was refused"));
    }
    options.changed(location.id);
    return { document, exclusionId, dependants, location, sourceId: source.id };
  }

  /** The end of an excluded reference: recorded in its library, its own copies of the files removed. */
  async function deleteFromLibrary(
    location: LibraryLocation & { readonly root: string },
    sourceId: string,
    inboxId: string,
  ) {
    // The files of the references joined with it go with it.
    const hashes = LibraryCatalog.open(location.root)
      .idsOf(sourceId)
      .flatMap((id) => recordedAssetHashes(location.root, id));
    const written = await recordExclusion(location.root, {
      sourceId,
      op: "delete",
      actor: { id: person },
      ts: options.now().toISOString(),
      inboxId,
    });
    if (!written.accepted)
      throw refused(written.problems, refusal("rejected", "the deletion was refused"));
    removeSourceBytes(location.root, hashes);
    options.changed(location.id);
  }

  const cannotDelete = (
    qualifiedRef: string,
    dependants: Awaited<ReturnType<typeof dependantsOf>>,
  ) =>
    refusal(
      "has_dependants",
      "{qualifiedRef} cannot be deleted: {dependants} rest on it. Retract the source in the ledger and settle those first, or exclude it instead",
      { qualifiedRef, dependants: describeDependants(dependants) },
    );

  /** Bring an excluded reference back as itself (same id, its edits and PDF). Undefined when it is no longer excluded. */
  async function restoreExcluded(
    record: InboxRecord,
    location: LibraryLocation,
    docId: string,
  ): Promise<Methods["imports.promote"]["result"] | undefined> {
    const from = record.document.excludedFrom as InboxExclusion;
    const root = location.root as string;
    if (
      exclusionsInForce(loadCatalogState(root).state.exclusions).get(from.sourceId)?.op !==
      "exclude"
    )
      return undefined;
    const now = inboxEffectiveFields(record) as Record<string, unknown>;
    // One work, one record: an identifier another record took while this one waited is refused, as imports.update does.
    for (const scheme of IDENTIFIER_SCHEMES) {
      const value = now[scheme];
      if (typeof value !== "string" || value.trim() === "") continue;
      const key = identifierKey(scheme, value);
      const inLibrary = loadLibraryState(root).sources.find(({ source }) =>
        source.externalIds.some(
          (x) => x.scheme === scheme && identifierKey(scheme, x.value) === key,
        ),
      );
      const waiting = inboxRecords(workspace).find((other) => {
        if (other.document.id === docId || other.promotion !== undefined) return false;
        const held = inboxEffectiveFields(other)[scheme];
        return typeof held === "string" && identifierKey(scheme, held) === key;
      });
      const holder: IdentifierHolder | undefined =
        inLibrary !== undefined
          ? {
              label: location.name ?? location.id,
              ref: qualifyRef(location.id, inLibrary.source.id),
              waiting: false,
            }
          : waiting === undefined
            ? undefined
            : { label: "Documents to review", ref: waiting.document.id, waiting: true };
      if (holder !== undefined) throw alreadyBelongs(scheme, value, holder);
    }
    const written = await recordExclusion(root, {
      sourceId: from.sourceId,
      op: "restore",
      actor: { id: person },
      ts: options.now().toISOString(),
      inboxId: docId,
    });
    if (!written.accepted)
      throw refused(written.problems, refusal("rejected", "the restore was refused"));
    const catalog = LibraryCatalog.open(root);
    const source = catalog.source(from.sourceId);
    if (source === undefined)
      throw refusal("rejected", "{sourceId} did not come back", { sourceId: from.sourceId });
    // What the person typed while the document waited is an edit of the reference that comes back.
    const typed: Record<string, unknown> = {};
    for (const name of Object.keys(record.edits))
      if ((SOURCE_EDIT_FIELDS as readonly string[]).includes(name)) typed[name] = now[name] ?? null;
    const changes = planChanges(
      sourceFieldsInForce(catalog.state, source.id),
      typed,
      SOURCE_EDIT_FIELDS,
    );
    if (changes.length > 0) {
      const edited = await recordSourceEdit(root, {
        sourceId: source.id,
        actor: { id: person },
        ts: options.now().toISOString(),
        changes,
      });
      if (!edited.accepted)
        throw refused(edited.problems, refusal("rejected", "the edit was refused"));
    }
    recordInboxPromotion(workspace, docId, {
      libraryId: location.id,
      sourceId: source.id,
      importId: source.provenance.importId,
      by: person,
      ts: options.now().toISOString(),
    });
    options.changed(location.id);
    return {
      id: docId,
      libraryId: location.id,
      sourceId: source.id,
      importId: source.provenance.importId,
    };
  }

  return {
    restoreExcluded,
    methods: {
      /** A reference leaves the reading view and waits in Documents to review (ADR-0058). Reversible with imports.promote. */
      sourceExclude(
        params: Methods["library.source.exclude"]["params"],
      ): Promise<Methods["library.source.exclude"]["result"]> {
        return domainAsync(async () => {
          const done = await excludeSource(params.qualifiedRef, params.reason);
          return {
            id: done.document.id,
            qualifiedRef: params.qualifiedRef,
            libraryId: done.location.id,
            sourceId: done.sourceId,
            exclusionId: done.exclusionId,
            dependants: done.dependants,
          };
        });
      },

      /** Excluded and discarded in one act (ADR-0058). Refused when the ledger rests on the reference. */
      sourceDelete(
        params: Methods["library.source.delete"]["params"],
      ): Promise<Methods["library.source.delete"]["result"]> {
        return domainAsync(async () => {
          if (params.confirm !== true)
            throw new InvalidParams("params.confirm: deleting a reference needs confirm: true");
          const { opened, source } = editable(params.qualifiedRef);
          refuseReadOnly(opened.location, "be deleted");
          const dependants = await dependantsOf(
            workspace,
            opened.location.root,
            source.id,
            opened.location.id,
          );
          if (hasLedgerDependants(dependants)) throw cannotDelete(params.qualifiedRef, dependants);
          const done = await excludeSource(params.qualifiedRef, undefined);
          await deleteFromLibrary(done.location, done.sourceId, done.document.id);
          const gone = discardInboxDocument(
            workspace,
            done.document.id,
            person,
            options.now().toISOString(),
          );
          return {
            qualifiedRef: params.qualifiedRef,
            id: done.document.id,
            exclusionId: done.exclusionId,
            bytesDeleted: gone.bytesDeleted,
            keptNotes: [...dependants.notes],
          };
        });
      },

      /** A waiting document is removed for good (ADR-0058); an excluded reference is deleted from its library too. */
      importsDiscard(
        params: Methods["imports.discard"]["params"],
      ): Promise<Methods["imports.discard"]["result"]> {
        return domainAsync(async () => {
          const record = inboxRecord(workspace, params.id);
          if (record === undefined)
            throw refusal("not_found", "unknown document: {id}", { id: params.id });
          if (record.promotion !== undefined)
            throw refusal(
              "rejected",
              "{id} is already in {libraryId} as {sourceId}: exclude or delete it from there",
              {
                id: params.id,
                libraryId: record.promotion.libraryId,
                sourceId: record.promotion.sourceId,
              },
            );
          const from = record.document.excludedFrom;
          let deletedFromLibrary = false;
          let keptNotes: { id: string; notePath: string }[] = [];
          if (from !== undefined) {
            const location = find(from.libraryId);
            if (
              usable(location) &&
              exclusionsInForce(loadCatalogState(location.root).state.exclusions).get(from.sourceId)
                ?.op === "exclude"
            ) {
              refuseReadOnly(location, "be deleted");
              const qualified = qualifyRef(from.libraryId, from.sourceId);
              const dependants = await dependantsOf(
                workspace,
                location.root,
                from.sourceId,
                location.id,
              );
              if (hasLedgerDependants(dependants)) throw cannotDelete(qualified, dependants);
              keptNotes = [...dependants.notes];
              await deleteFromLibrary(location, from.sourceId, params.id);
              deletedFromLibrary = true;
            }
          }
          const gone = discardInboxDocument(
            workspace,
            params.id,
            person,
            options.now().toISOString(),
          );
          options.changed(record.document.libraryId);
          return { id: params.id, bytesDeleted: gone.bytesDeleted, deletedFromLibrary, keptNotes };
        });
      },
    },
  };
}
export type LibraryRemoval = ReturnType<typeof createLibraryRemoval>;
