/**
 * Finding the DOI of the references that have none (ADR-0010 decisions 2 and 4), as the step *DOIs* of *Complete this
 * library*. A DOI another identifier of the reference leads to (its arXiv or OpenAlex number, or its link) is the
 * work's own and is recorded with the database that holds it. A work found only by its title is a suggestion: the person
 * accepts it, and it becomes their edit, or rejects it, and it is not suggested again.
 */
import type { HttpClient } from "@kinquiria/discovery";
import {
  applyEnrichment,
  type DoiMatchRecord,
  LibraryCatalog,
  parseQualifiedRef,
  pendingDoiMatches,
  qualifyRef,
  recordDoiMatch,
  rejectedDois,
  type SourceEditField,
  type SourceEditValue,
  type SourceRecord,
  sourceFieldsInForce,
} from "@kinquiria/library";
import {
  createPasses,
  type Libraries,
  type Library,
  librariesOf,
  writableLibrary,
} from "./background-pass.js";
import {
  doiByNumber,
  doiOf,
  type LookupFields,
  lookupDoiFields,
  providerName,
} from "./doi-lookup.js";
import { domain, domainAsync, MethodError, refusal } from "./errors.js";
import type { DoiLookupTask, Methods } from "./methods.js";
import { readSought, sameTitle } from "./reference-find.js";
import { agreed, agreement, searchByTitle } from "./title-search.js";

const ACTOR = { id: "app:doi-lookup" };
/** The page of a work in PubMed, which names its number. */
const PUBMED = /pubmed(?:\.ncbi\.nlm\.nih\.gov|\/)\/?(\d{5,9})\b/i;
type Counts = { -readonly [K in keyof NonNullable<DoiLookupTask["progress"]>["counts"]]: number };
type Came = keyof Counts;

/** The suggestion that waits on one reference, for its details. */
export function doiMatchOf(
  catalog: LibraryCatalog,
  sourceId: string,
  held: { readonly authors: readonly string[]; readonly year?: number | undefined },
): Methods["library.source"]["result"]["metadata"]["doiMatch"] {
  const match = pendingDoiMatches(catalog.state).get(sourceId);
  if (match === undefined) return undefined;
  const { title, authors, year, venue } = match.work;
  const { author: sameAuthor, year: sameYear } = agreement(held, match.work);
  return {
    doi: match.doi,
    by: match.provider,
    title,
    asOf: match.ts,
    ...(authors === undefined ? {} : { authors: [...authors] }),
    ...(year === undefined ? {} : { year }),
    ...(venue === undefined ? {} : { venue }),
    ...(sameAuthor === undefined ? {} : { sameAuthor }),
    ...(sameYear === undefined ? {} : { sameYear }),
  };
}

export function createDoiMatchService(options: {
  http: HttpClient;
  now: () => Date;
  /** The person, as the library records them. */
  person: () => string;
  target: Libraries["target"];
  writable: Libraries["writable"];
  /** The person's edit of a reference: it refuses a DOI another reference holds. */
  setDoi(qualifiedRef: string, doi: string): Promise<unknown>;
  changed(libraryId: string): void;
  emit(task: DoiLookupTask): void;
}) {
  const ts = () => options.now().toISOString();
  const lackingOf = (library: Library) => {
    const { state } = LibraryCatalog.open(library.root);
    return state.sources.filter((source) => doiOf(source) === undefined);
  };
  const noGrant = () =>
    refusal("network_not_granted", "this build has no network grant; online lookup is unavailable");
  let failure: string | undefined;

  /** The DOI another identifier of the reference leads to. */
  async function statedDoi(
    source: SourceRecord,
    published: boolean,
  ): Promise<{ doi?: string; failed?: boolean }> {
    for (const { scheme, value } of source.externalIds) {
      if (scheme === "url") {
        const sought = readSought(value);
        if (sought.kind === "doi" && !(published && sought.value.startsWith("10.48550/")))
          return { doi: sought.value };
      }
      // The DOI of a preprint is not the DOI of the article it became.
      if (scheme === "arxiv" && !published)
        return { doi: `10.48550/arxiv.${value.replace(/v\d+$/, "").toLowerCase()}` };
      const pubmed = scheme === "url" ? PUBMED.exec(value)?.[1] : undefined;
      if (pubmed !== undefined || scheme === "openalex") {
        const answer = await (pubmed === undefined
          ? doiByNumber("openalex", value, options.http)
          : doiByNumber("pmid", pubmed, options.http));
        if (answer.status === "no_grant") throw noGrant();
        if (answer.status === "unreachable") {
          failure = answer.reason;
          return { failed: true };
        }
        if (answer.found !== undefined) return { doi: answer.found };
      }
    }
    return {};
  }

  /** Look for the DOI of one reference, and say what came of it. */
  async function findOne(library: Library, sourceId: string): Promise<Came> {
    const { state } = LibraryCatalog.open(library.root);
    const source = state.sources.find(({ id }) => id === sourceId);
    if (source === undefined || doiOf(source) !== undefined) return "found";
    if (pendingDoiMatches(state).has(sourceId)) return "by_title";
    const held = sourceFieldsInForce(state, sourceId) as LookupFields;
    const taken = (doi: string) => state.sources.some((other) => doiOf(other) === doi);

    const stated = await statedDoi(source, (held.container ?? "") !== "");
    if (stated.failed) return "failed";
    if (stated.doi !== undefined) {
      const { doi } = stated;
      if (taken(doi)) return "taken";
      const lookup = await lookupDoiFields(doi, options.http);
      if (lookup.status === "no_grant") throw noGrant();
      if (lookup.status === "unreachable") {
        failure = lookup.reason;
        return "failed";
      }
      if (lookup.status === "found") {
        const done = await applyEnrichment(library.root, {
          sourceId,
          actor: ACTOR,
          ts: ts(),
          answer: {
            provider: providerName(lookup.provider),
            fields: { ...lookup.fields, doi } as Partial<Record<SourceEditField, SourceEditValue>>,
            coverage: lookup.coverage,
          },
        });
        if (!done.filled.includes("doi")) return "failed";
        options.changed(library.id);
        return "found";
      }
    }

    const { title } = held;
    if (title === undefined || title.trim() === "") return "not_found";
    const answer = await searchByTitle(title, held.authors?.[0], options.http);
    if (answer.status === "no_grant") throw noGrant();
    if (answer.status === "unreachable") {
      failure = answer.reason;
      return "failed";
    }
    const rejected = rejectedDois(state.doiMatches, sourceId);
    const [best] = answer.works
      .filter(
        (work) =>
          sameTitle(work.title, title) &&
          !rejected.has(work.doi) &&
          // Another author and another year under the same words is another work.
          agreed(held, work) > -2,
      )
      .sort((a, b) => agreed(held, b) - agreed(held, a));
    if (best === undefined) return "not_found";
    const { doi } = best;
    if (taken(doi)) return "taken";
    const kept = await recordDoiMatch(library.root, {
      sourceId,
      state: "proposed",
      doi,
      provider: "crossref",
      work: {
        title: best.title,
        ...(best.authors === undefined ? {} : { authors: best.authors }),
        ...(best.year === undefined ? {} : { year: best.year }),
        ...(best.container === undefined ? {} : { venue: best.container }),
      },
      actor: ACTOR,
      ts: ts(),
    });
    if (!kept.accepted) throw new Error(kept.problems.join("; "));
    options.changed(library.id);
    return "by_title";
  }

  const passes = createPasses<DoiLookupTask>({
    kind: "doi_lookup",
    prefix: "DL",
    failed: "looking for the DOIs failed",
    libraries: options,
    emit: options.emit,
    async run(libraries, { signal, progress }) {
      const work = libraries.flatMap((library) =>
        lackingOf(library).map((source) => ({ library, sourceId: source.id })),
      );
      const counts: Counts = { found: 0, by_title: 0, not_found: 0, taken: 0, failed: 0 };
      failure = undefined;
      let done = 0;
      const say = () => progress({ done, total: work.length, counts: { ...counts } });
      say();
      for (const { library, sourceId } of work) {
        if (signal.aborted) break;
        counts[await findOne(library, sourceId)]++;
        done++;
        say();
      }
      return counts.failed > 0 && counts.failed === done ? failure : undefined;
    },
  });

  return {
    ...passes,
    preview: (
      params: Methods["library.dois.preview"]["params"],
    ): Methods["library.dois.preview"]["result"] =>
      domain(() => ({
        missing: librariesOf(options, params.libraryId).reduce(
          (sum, library) => sum + lackingOf(library).length,
          0,
        ),
      })),

    /** The references whose DOI was found by title and wait for the person, in the libraries they can change. */
    list: (): Methods["library.dois.list"]["result"] =>
      domain(() => ({
        pending: options.writable().flatMap((library) =>
          [...pendingDoiMatches(LibraryCatalog.open(library.root).state)].map(
            ([sourceId, { ts: asOf }]) => ({
              qualifiedRef: qualifyRef(library.id, sourceId),
              asOf,
            }),
          ),
        ),
      })),

    /** The person's answer to one of them. */
    decide: (params: Methods["library.dois.decide"]["params"]): Promise<Record<string, never>> =>
      domainAsync(async () => {
        const { libraryId, sourceId } = parseQualifiedRef(params.qualifiedRef);
        const library = writableLibrary(options, libraryId);
        const match = pendingDoiMatches(LibraryCatalog.open(library.root).state).get(sourceId);
        if (match === undefined)
          throw refusal("rejected", "no DOI waits for a decision on {sourceId}", { sourceId });
        if (params.decision === "accepted") await options.setDoi(params.qualifiedRef, match.doi);
        const answered: Omit<DoiMatchRecord, "recordVersion" | "id"> = {
          sourceId,
          state: params.decision,
          doi: match.doi,
          provider: match.provider,
          actor: { id: options.person() },
          ts: ts(),
        };
        const kept = await recordDoiMatch(library.root, answered);
        if (!kept.accepted) throw new MethodError("rejected", kept.problems.join("; "));
        options.changed(libraryId);
        return {};
      }),
  };
}
