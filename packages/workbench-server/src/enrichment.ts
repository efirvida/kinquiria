/**
 * Asking the databases for what a reference lacks (ADR-0010 decision 2). One reference, or every
 * reference of a library that no enrichment has filled yet, as a background task like the full texts.
 * The lookup is `lookupDoiFields` (Crossref, then OpenAlex) over the client Discover uses, so an offline
 * build says so and sends nothing. What was asked, answered and filled is recorded by the library
 * (`applyEnrichment`): a field a person edited is never overwritten, and a repeat changes nothing.
 */
import type { HttpClient } from "@kinquiria/discovery";
import {
  applyEnrichment,
  type EnrichmentAnswer,
  enrichmentOf,
  LibraryCatalog,
  qualifyRef,
  type SourceEditField,
  type SourceEditValue,
} from "@kinquiria/library";
import {
  createPasses,
  type Libraries,
  type Library,
  librariesOf,
  writableLibrary,
} from "./background-pass.js";
import { doiOf, lookupDoiFields, NO_GRANT_MESSAGE, providerName } from "./doi-lookup.js";
import { domain, domainAsync, MethodError, refusal } from "./errors.js";
import type { EnrichmentTask, Methods } from "./methods.js";

type Result = Methods["library.enrich"]["result"];
const ACTOR = { id: "app:enrichment" };
type Counts = { -readonly [K in keyof NonNullable<EnrichmentTask["progress"]>["counts"]]: number };

export function createEnrichmentService(options: {
  http: HttpClient;
  now: () => Date;
  target: Libraries["target"];
  writable: Libraries["writable"];
  changed(libraryId: string): void;
  emit(task: EnrichmentTask): void;
}) {
  /** The references no enrichment has filled, and which of them can be looked up by their DOI. */
  const pendingOf = (library: Library) => {
    const catalog = LibraryCatalog.open(library.root);
    const notEnriched = catalog.state.sources.filter(
      (source) => enrichmentOf(catalog.state.enrichments, source.id).status === "not_enriched",
    );
    return {
      notEnriched,
      lookable: notEnriched.filter((source) => doiOf(source) !== undefined),
    };
  };

  /** Look one reference up, record the attempt, and say what came of it. */
  async function enrichOne(library: Library, sourceId: string, http: HttpClient): Promise<Result> {
    const source = LibraryCatalog.open(library.root).source(sourceId);
    if (source === undefined)
      throw refusal("not_found", "unknown source: {qualifiedRef}", {
        qualifiedRef: `${library.id}:${sourceId}`,
      });
    const doi = doiOf(source);
    const lookup = doi === undefined ? undefined : await lookupDoiFields(doi, http);
    if (lookup?.status === "no_grant")
      throw new MethodError("network_not_granted", NO_GRANT_MESSAGE);

    const asked = lookup !== undefined && "coverage" in lookup ? lookup.coverage : [];
    const answer: EnrichmentAnswer =
      lookup?.status === "found"
        ? {
            provider: providerName(lookup.provider),
            fields: lookup.fields as Partial<Record<SourceEditField, SourceEditValue>>,
            coverage: asked,
          }
        : {
            fields: {},
            coverage: asked,
            reason:
              doi === undefined
                ? "this reference has no DOI, and references are not looked up by title"
                : lookup?.status === "unreachable"
                  ? `a database could not be reached (${lookup.reason})`
                  : lookup?.status === "nothing_found"
                    ? "no database knows this DOI"
                    : "the DOI is not valid",
          };
    const done = await applyEnrichment(library.root, {
      sourceId,
      actor: ACTOR,
      ts: options.now().toISOString(),
      answer,
    });
    // Nothing was written when the library refused the attempt: that is a failure of this run, not an answer.
    const written = done.recordId !== undefined || done.status === "unchanged";
    if (done.recordId !== undefined) options.changed(library.id);
    const status: Result["status"] = !written
      ? "failed"
      : lookup?.status === "found"
        ? done.filled.length === 0
          ? "nothing_to_add"
          : "enriched"
        : lookup?.status === "nothing_found"
          ? "not_found"
          : "failed";
    return {
      status,
      filled: [...done.filled],
      coverage: asked.map((item) => ({ ...item })),
      problems: [...done.problems, ...(lookup && "problems" in lookup ? lookup.problems : [])],
      ...(answer.provider === undefined ? {} : { provider: answer.provider }),
      ...(answer.reason === undefined ? {} : { reason: answer.reason }),
    };
  }

  const passes = createPasses<EnrichmentTask>({
    kind: "enrichment",
    prefix: "N",
    failed: "enriching the references failed",
    libraries: options,
    emit: options.emit,
    async run(libraries, { signal, progress }) {
      const counts: Counts = { enriched: 0, nothing_to_add: 0, not_found: 0, failed: 0 };
      const work = libraries.flatMap((library) =>
        pendingOf(library).lookable.map((source) => ({ library, sourceId: source.id })),
      );
      let done = 0;
      const say = (current: string[]) =>
        progress({ done, total: work.length, counts: { ...counts }, current });
      say([]);
      for (const { library, sourceId } of work) {
        if (signal.aborted) break;
        say([qualifyRef(library.id, sourceId)]);
        counts[(await enrichOne(library, sourceId, options.http)).status]++;
        done++;
        say([]);
      }
      return undefined;
    },
  });

  return {
    preview(params: Methods["library.enrichments.preview"]["params"]) {
      return domain(() => {
        let notEnriched = 0;
        let lookable = 0;
        for (const library of librariesOf(options, params.libraryId)) {
          const found = pendingOf(library);
          notEnriched += found.notEnriched.length;
          lookable += found.lookable.length;
        }
        return { notEnriched, lookable, skipped: notEnriched - lookable };
      });
    },

    ...passes,

    /** One reference, by the person's request. Offline is refused, not recorded: nothing was asked. */
    async get(params: Methods["library.enrich"]["params"]): Promise<Result> {
      const library = writableLibrary(options, params.libraryId);
      return domainAsync(() => enrichOne(library, params.sourceId, options.http));
    },
  };
}
