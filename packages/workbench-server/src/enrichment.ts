/**
 * Asking the databases for what a reference lacks (ADR-0010 decision 2). One reference, or every
 * reference of a library that no enrichment has filled yet, as a background task like the full texts.
 * The lookup is `lookupDoiFields` (Crossref, then OpenAlex) over the client Discover uses, so an offline
 * build says so and sends nothing. What was asked, answered and filled is recorded by the library
 * (`applyEnrichment`): a field a person edited is never overwritten, and a repeat changes nothing.
 *
 * A reference that enters while the application is open is asked about by itself, once and after a quiet moment, unless the
 * person turned that off. Those that were there before wait for the person: a library is not sent out for being opened.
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
import { doiOf, lookupDoiFields, noNetworkGrant, providerName } from "./doi-lookup.js";
import { domain, domainAsync, refusal } from "./errors.js";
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
  /** Whether new references are completed by themselves now. */
  automatic(): boolean;
  /** Quiet time after a change before the new references are asked about. Default 5000 ms. */
  delayMs?: number | undefined;
  /** How long it rests after a time when nobody answered. Default ten minutes. */
  restMs?: number | undefined;
}) {
  const opened = options.now().getTime();
  /** The new references that were asked about by themselves, whatever came of it: only a person asks again. */
  const asked = new Set<string>();
  const waiting = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let closed = false;
  /** Nobody answered: until then it does not ask by itself. */
  let restsUntil = 0;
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
  async function enrichOne(
    library: Library,
    sourceId: string,
    http: HttpClient,
    byItself = false,
  ): Promise<Result> {
    const source = LibraryCatalog.open(library.root).source(sourceId);
    if (source === undefined)
      throw refusal("not_found", "unknown source: {qualifiedRef}", {
        qualifiedRef: `${library.id}:${sourceId}`,
      });
    const doi = doiOf(source);
    const lookup = doi === undefined ? undefined : await lookupDoiFields(doi, http);
    if (lookup?.status === "no_grant") throw noNetworkGrant();

    const asked = lookup !== undefined && "coverage" in lookup ? lookup.coverage : [];
    const answer: EnrichmentAnswer =
      lookup?.status === "found"
        ? {
            provider: providerName(lookup.provider),
            fields: lookup.fields as Partial<Record<SourceEditField, SourceEditValue>>,
            people: lookup.people,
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
    // Nobody asked for it: it is no attempt of the reference that nobody was there to answer.
    if (byItself && lookup?.status === "unreachable")
      return {
        status: "failed",
        filled: [],
        coverage: asked.map((item) => ({ ...item })),
        problems: [],
        reason: answer.reason ?? "",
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
        ? done.filled.length === 0 && done.people === undefined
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
    async run(libraries, { signal, progress, only }) {
      const counts: Counts = { enriched: 0, nothing_to_add: 0, not_found: 0, failed: 0 };
      const work = libraries.flatMap((library) =>
        pendingOf(library)
          .lookable.filter(({ id }) => only === undefined || only.has(qualifyRef(library.id, id)))
          .map((source) => ({ library, sourceId: source.id })),
      );
      let done = 0;
      const say = (current: string[]) =>
        progress({ done, total: work.length, counts: { ...counts }, current });
      say([]);
      for (const { library, sourceId } of work) {
        if (signal.aborted || (only !== undefined && !options.automatic())) break;
        say([qualifyRef(library.id, sourceId)]);
        const { status, reason, coverage } = await enrichOne(
          library,
          sourceId,
          options.http,
          only !== undefined,
        );
        counts[status]++;
        done++;
        say([]);
        // By itself it does not insist when nobody answers: it rests, and then asks about this one and the rest.
        if (
          only !== undefined &&
          status === "failed" &&
          coverage.length > 0 &&
          coverage.every(({ outcome }) => outcome === "failed")
        ) {
          for (const left of work.slice(done - 1)) {
            asked.delete(qualifyRef(left.library.id, left.sourceId));
            waiting.add(left.library.id);
          }
          restsUntil = Date.now() + (options.restMs ?? 10 * 60_000);
          later();
          return reason;
        }
      }
      return undefined;
    },
  });

  /** The references of a library that entered since the application was opened and nobody asked about. */
  function newIn(library: Library): string[] {
    const { state } = LibraryCatalog.open(library.root);
    const entered = new Map(
      state.imports.map(({ id, admittedAt }) => [id, Date.parse(admittedAt ?? "")]),
    );
    const fresh = state.sources.filter(
      (source) =>
        (entered.get(source.provenance.importId) ?? 0) > opened &&
        doiOf(source) !== undefined &&
        !asked.has(qualifyRef(library.id, source.id)),
    );
    if (fresh.length === 0) return [];
    const tried = new Set(state.enrichments.map(({ sourceId }) => sourceId));
    return fresh.filter(({ id }) => !tried.has(id)).map(({ id }) => qualifyRef(library.id, id));
  }

  function askNew(): void {
    timer = undefined;
    if (closed) return;
    // One pass at a time: the new ones wait for the one that runs.
    if (passes.tasks().some(({ state }) => state === "running" || state === "queued")) {
      later();
      return;
    }
    if (!options.automatic()) waiting.clear();
    for (const library of options.writable()) {
      if (!waiting.delete(library.id)) continue;
      const refs = newIn(library);
      if (refs.length === 0) continue;
      for (const ref of refs) asked.add(ref);
      passes.start({ libraryId: library.id }, new Set(refs));
    }
    waiting.clear();
  }
  function later(): void {
    clearTimeout(timer);
    timer = setTimeout(askNew, Math.max(options.delayMs ?? 5000, restsUntil - Date.now()));
    timer.unref();
  }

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

    /** A library changed: after a quiet moment, its new references are asked about. */
    schedule(libraryId: string): void {
      if (closed || !options.automatic()) return;
      waiting.add(libraryId);
      later();
    },

    async close(): Promise<void> {
      closed = true;
      clearTimeout(timer);
      await passes.close();
    },

    /** One reference, by the person's request. Offline is refused, not recorded: nothing was asked. */
    async get(params: Methods["library.enrich"]["params"]): Promise<Result> {
      const library = writableLibrary(options, params.libraryId);
      return domainAsync(() => enrichOne(library, params.sourceId, options.http));
    },
  };
}
