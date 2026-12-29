/**
 * Asking whether references were retracted, and what the person decides (ADR-0020 decisions 3 and 4). The databases are
 * asked only when the person starts it (*Complete this library*), through the client Discover uses: an offline build says
 * so and sends nothing. A report never marks a work: it waits for the person, with the claims and the passages that rest
 * on it.
 */
import type { HttpClient } from "@kinquiria/discovery";
import {
  LibraryCatalog,
  parseQualifiedRef,
  qualifyRef,
  type RetractionAnswer,
  recordRetractionCheck,
  recordRetractionDecision,
  retractionStandings,
} from "@kinquiria/library";
import {
  createPasses,
  type Libraries,
  type Library,
  librariesOf,
  writableLibrary,
} from "./background-pass.js";
import { checkRetraction, doiOf } from "./doi-lookup.js";
import { domain, domainAsync, MethodError, refusal } from "./errors.js";
import type { Methods, RetractionTask } from "./methods.js";

const CHECKER = { id: "app:retraction-check" };
/** How many references are kept together: a stopped run keeps the ones already kept. */
const BATCH = 20;
type Counts = { -readonly [K in keyof NonNullable<RetractionTask["progress"]>["counts"]]: number };

export function createRetractionService(options: {
  http: HttpClient;
  now: () => Date;
  /** The person, as the library records them. */
  person: () => string;
  target: Libraries["target"];
  writable: Libraries["writable"];
  /** The claims that rest on each reference, by qualified ref. */
  claims(libraries: readonly Library[]): Promise<ReadonlyMap<string, readonly string[]>>;
  /** Marks the source in the ledger of its library, so that what rests on it says so. */
  mark(library: Library, sourceId: string, reason: string): Promise<void>;
  /** How a person names a reference. */
  nameOf(qualifiedRef: string): string | undefined;
  changed(libraryId: string): void;
  emit(task: RetractionTask): void;
}) {
  const passes = createPasses<RetractionTask>({
    kind: "retraction_check",
    prefix: "RT",
    failed: "checking the references failed",
    libraries: options,
    emit: options.emit,
    async run(libraries, { signal, progress }) {
      const work = libraries.map((library) => {
        const { sources } = LibraryCatalog.open(library.root).state;
        return { library, sources, lookable: sources.filter((one) => doiOf(one) !== undefined) };
      });
      const total = work.reduce((sum, { lookable }) => sum + lookable.length, 0);
      const counts: Counts = {
        checked: 0,
        reported: 0,
        noticed: 0,
        not_found: 0,
        failed: 0,
        no_doi: work.reduce((sum, one) => sum + one.sources.length - one.lookable.length, 0),
      };
      let done = 0;
      const say = () => progress({ done, total, counts: { ...counts } });
      say();
      let failure: string | undefined;
      for (const { library, lookable } of work) {
        let answers: RetractionAnswer[] = [];
        let unknown: string[] = [];
        const keep = async () => {
          if (answers.length + unknown.length === 0) return;
          const kept = await recordRetractionCheck(library.root, {
            answers,
            unknown,
            actor: CHECKER,
            ts: options.now().toISOString(),
          });
          if (!kept.accepted) throw new Error(kept.problems.join("; "));
          answers = [];
          unknown = [];
          options.changed(library.id);
        };
        try {
          for (const [index, source] of lookable.entries()) {
            if (signal.aborted) break;
            const answer = await checkRetraction(doiOf(source) as string, options.http);
            if (answer.status === "no_grant")
              throw refusal(
                "network_not_granted",
                "this build has no network grant; online lookup is unavailable",
              );
            if (answer.status === "answered") {
              counts.checked++;
              if (answer.answers.some((one) => one.reported)) counts.reported++;
              if (answer.answers.some((one) => one.notices !== undefined)) counts.noticed++;
              answers.push(...answer.answers.map((one) => ({ sourceId: source.id, ...one })));
            } else {
              counts[answer.status]++;
              if (answer.status === "failed") failure = answer.reason;
              else unknown.push(source.id);
            }
            done++;
            if (index % BATCH === BATCH - 1) await keep();
            say();
          }
        } finally {
          await keep();
        }
      }
      // Nobody could be reached at all: that is a failure, never "nothing was reported".
      return counts.failed > 0 && counts.failed === done ? failure : undefined;
    },
  });

  return {
    preview(params: Methods["library.retractions.preview"]["params"]) {
      return domain((): Methods["library.retractions.preview"]["result"] => {
        let never = 0;
        let skipped = 0;
        let last = "";
        for (const library of librariesOf(options, params.libraryId)) {
          const { state } = LibraryCatalog.open(library.root);
          const standings = retractionStandings(state);
          for (const source of state.sources) {
            const asOf = standings.get(source.id)?.asOf ?? "";
            if (asOf === "") never++;
            else if (asOf > last) last = asOf;
            if (doiOf(source) === undefined) skipped++;
          }
        }
        return { never, skipped, ...(last === "" ? {} : { last }) };
      });
    },

    ...passes,

    /** The reports the person has not decided about, in the libraries they can change. */
    async list(): Promise<Methods["library.retractions.list"]["result"]> {
      return domainAsync(async () => {
        const waiting = options.writable().flatMap((library) => {
          const catalog = LibraryCatalog.open(library.root);
          return [...retractionStandings(catalog.state)].flatMap(([sourceId, standing]) =>
            standing.pending && catalog.source(sourceId) !== undefined
              ? [{ library, sourceId, standing }]
              : [],
          );
        });
        if (waiting.length === 0) return { pending: [] };
        const claims = await options.claims(waiting.map(({ library }) => library));
        return {
          pending: waiting.map(({ library, sourceId, standing }) => {
            const qualifiedRef = qualifyRef(library.id, sourceId);
            return {
              qualifiedRef,
              name: options.nameOf(qualifiedRef) ?? sourceId,
              by: [...standing.by],
              asOf: standing.asOf,
              claims: claims.get(qualifiedRef)?.length ?? 0,
            };
          }),
        };
      });
    },

    /** The person marked a source from its claims, with no report to answer: the library keeps the same decision. */
    async marked(qualifiedRef: string, reason: string): Promise<void> {
      const { libraryId, sourceId: named } = parseQualifiedRef(qualifiedRef);
      const library = writableLibrary(options, libraryId);
      const catalog = LibraryCatalog.open(library.root);
      const { state } = catalog;
      const sourceId = catalog.resolve(named);
      await recordRetractionDecision(library.root, {
        sourceId,
        decision: "accepted",
        reason,
        reportedBy: retractionStandings(state).get(sourceId)?.by ?? [],
        actor: { id: options.person() },
        ts: options.now().toISOString(),
      });
      options.changed(libraryId);
    },

    /** The person's decision about a report. Accepted, the ledger marks the source and what rests on it says so. */
    async decide(
      params: Methods["library.retractions.decide"]["params"],
    ): Promise<Record<string, never>> {
      return domainAsync(async () => {
        const { libraryId, sourceId } = parseQualifiedRef(params.qualifiedRef);
        const library = writableLibrary(options, libraryId);
        const catalog = LibraryCatalog.open(library.root);
        if (catalog.source(sourceId) === undefined)
          throw refusal("not_found", "unknown source: {ref}", { ref: params.qualifiedRef });
        const standing = retractionStandings(catalog.state).get(sourceId);
        if (standing?.pending !== true)
          throw refusal("rejected", "no report waits for a decision on {sourceId}", { sourceId });
        const reason = params.reason?.trim() ?? "";
        if (params.decision === "rejected" && reason === "")
          throw refusal("rejected", "say why it is not marked");
        if (params.decision === "accepted")
          await options.mark(library, sourceId, reason || `reported by ${standing.by.join(", ")}`);
        const kept = await recordRetractionDecision(library.root, {
          sourceId,
          decision: params.decision,
          reason,
          reportedBy: standing.by,
          actor: { id: options.person() },
          ts: options.now().toISOString(),
        });
        if (!kept.accepted) throw new MethodError("rejected", kept.problems.join("; "));
        options.changed(libraryId);
        return {};
      });
    },
  };
}
