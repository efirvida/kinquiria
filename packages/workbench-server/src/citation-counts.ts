/**
 * Asking again how often the references of a library were cited (ADR-0010 decision 2), as the step *Citation counts* of
 * *Complete this library*. OpenAlex is asked by DOI, many at once, and its answer is kept with the day it was read. A
 * reference it does not know keeps what it had.
 */
import type { HttpClient } from "@kinquiria/discovery";
import { LibraryCatalog, recordCitationCounts } from "@kinquiria/library";
import { createPasses, type Libraries, librariesOf } from "./background-pass.js";
import { COUNT_BATCH, doiOf, lookupCitationCounts } from "./doi-lookup.js";
import { domain, refusal } from "./errors.js";
import type { CitationCountsTask, Methods } from "./methods.js";

const ACTOR = { id: "app:citation-counts" };
const PROVIDER = "openalex";

export function createCitationCountService(options: {
  http: HttpClient;
  now: () => Date;
  target: Libraries["target"];
  writable: Libraries["writable"];
  changed(libraryId: string): void;
  emit(task: CitationCountsTask): void;
}) {
  const passes = createPasses<CitationCountsTask>({
    kind: "citation_counts",
    prefix: "CC",
    failed: "reading the citation counts failed",
    libraries: options,
    emit: options.emit,
    async run(libraries, { signal, progress }) {
      const work = libraries.map((library) => {
        const { sources } = LibraryCatalog.open(library.root).state;
        const lookable = sources.flatMap((source) => {
          const doi = doiOf(source)?.toLowerCase();
          return doi === undefined ? [] : [{ sourceId: source.id, doi }];
        });
        return { library, lookable, noDoi: sources.length - lookable.length };
      });
      const total = work.reduce((sum, { lookable }) => sum + lookable.length, 0);
      const counts = {
        read: 0,
        not_found: 0,
        failed: 0,
        no_doi: work.reduce((sum, { noDoi }) => sum + noDoi, 0),
      };
      let done = 0;
      const say = () => progress({ done, total, counts: { ...counts } });
      say();
      let failure: string | undefined;
      for (const { library, lookable } of work)
        for (let at = 0; at < lookable.length && !signal.aborted; at += COUNT_BATCH) {
          const asked = lookable.slice(at, at + COUNT_BATCH);
          const answer = await lookupCitationCounts(
            asked.map(({ doi }) => doi),
            options.http,
          );
          if (answer.status === "no_grant")
            throw refusal(
              "network_not_granted",
              "this build has no network grant; online lookup is unavailable",
            );
          if (answer.status === "unreachable") {
            counts.failed += asked.length;
            failure = answer.reason;
          } else {
            const read = asked.flatMap(({ sourceId, doi }) => {
              const citations = answer.found.get(doi);
              return citations === undefined ? [] : [{ sourceId, citations }];
            });
            if (read.length > 0) {
              const kept = await recordCitationCounts(library.root, {
                provider: PROVIDER,
                actor: ACTOR,
                ts: options.now().toISOString(),
                counts: read,
              });
              if (!kept.accepted) throw new Error(kept.problems.join("; "));
              options.changed(library.id);
            }
            counts.read += read.length;
            counts.not_found += asked.length - read.length;
          }
          done += asked.length;
          say();
        }
      return counts.failed > 0 && counts.failed === done ? failure : undefined;
    },
  });
  return {
    ...passes,
    /** How many can be asked about, and when a count was last read. */
    preview: (
      params: Methods["library.citationCounts.preview"]["params"],
    ): Methods["library.citationCounts.preview"]["result"] =>
      domain(() => {
        let lookable = 0;
        let skipped = 0;
        let last = "";
        for (const library of librariesOf(options, params.libraryId)) {
          const { state } = LibraryCatalog.open(library.root);
          for (const source of state.sources)
            if (doiOf(source) === undefined) skipped++;
            else lookable++;
          for (const { asOf, fields } of state.descriptors)
            if (fields.citations !== undefined && asOf > last) last = asOf;
        }
        return { lookable, skipped, ...(last === "" ? {} : { last }) };
      }),
  };
}
