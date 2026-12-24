import { readProject } from "@kinquiria/harness";
import { MethodError } from "./errors.js";
import type { PreparedRecord } from "./methods/project-preparation.js";
import type { Methods, WorkbenchEvent } from "./protocol.js";

/** Keyword sets recognised ahead of time; the rest are recognised when a view asks. */
const MAX_KEYWORD_CHOICES = 100;
/** Time the optional reads (details, comparisons, recognised keywords) may take in all; the lists are always read. */
const OPTIONAL_BUDGET_MS = 8000;
type Snapshot = Methods["project.prepare"]["result"];
type Stage = Snapshot["stages"][number];
/** Only public, local, nonbinary projections. Every invocation reads current data anew. */
export function createProjectPreparation(options: {
  projectDir: string;
  read<M extends keyof Methods>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Methods[M]["result"]>;
  /** Makes the library of the project, when it is new and has none. */
  makeDefaultLibrary(): void;
  emit(event: WorkbenchEvent): void;
  revision(): number;
}) {
  return async (): Promise<Snapshot> => {
    readProject(options.projectDir); // A damaged descriptor is never replaced or reported ready.
    const deadline = Date.now() + OPTIONAL_BUDGET_MS;
    // On a large project each read takes seconds: what does not fit the budget is read when a view asks.
    const hasTime = () => Date.now() < deadline;
    const revision = options.revision();
    const records: PreparedRecord[] = [];
    const stages: Stage[] = [];
    const announce = (stage: Stage) =>
      options.emit({
        event: "project.preparing",
        data: { projectPath: options.projectDir, stage },
      });
    const read = async <M extends keyof Methods>(method: M, params: Methods[M]["params"]) => {
      const result = await options.read(method, params);
      records.push({ method, params, result });
      return result;
    };
    const load = async (stage: Stage["stage"], operation: () => Promise<void>) => {
      announce({ stage, status: "loading" });
      await operation();
      const done = { stage, status: "loaded" } as const;
      stages.push(done);
      announce(done);
    };
    await load("libraries", async () => {
      options.makeDefaultLibrary();
      const libraries = await read("library.libraries", {});
      // Match the table's first-page request, for the aggregate and each switcher choice.
      // The first page of each choice, and the detail of its rows, is what a view opens on. Later pages
      // and the other details are read when asked for: a large library must not hold the project closed.
      const detailed = new Set<string>();
      for (const libraryId of [
        undefined,
        ...libraries.path
          .filter((l) => l.status === "ok" || l.status === "unnamed")
          .map((l) => l.id),
      ]) {
        const scope = libraryId === undefined ? {} : { libraryId };
        const page = await read("library.sources", { ...scope, limit: 100 });
        for (const row of page.rows) {
          // Each read of a large library costs seconds: details are prefetched only while the budget lasts.
          if (detailed.has(row.qualifiedRef) || !hasTime()) continue;
          detailed.add(row.qualifiedRef);
          await read("library.source", { qualifiedRef: row.qualifiedRef });
        }
      }
    });
    await load("saved-search-results", async () => {
      await read("discover.providers", {});
      const saved = await read("discover.saved.list", {});
      const runs = await read("discover.runs", {});
      const runIds = new Set([
        ...runs.runs.map((run) => run.id),
        ...saved.saved.flatMap((search) => (search.lastRunId ? [search.lastRunId] : [])),
      ]);
      for (const runId of runIds) if (hasTime()) await read("discover.run", { runId });
      const expansions = await read("discover.expansions", {});
      for (const expansion of expansions.expansions)
        if (hasTime()) await read("discover.expansion", { expansionId: expansion.id });
    });
    // Neither manuscript proposals nor source metadata are comment/annotation threads.
    const unavailable: Stage = {
      stage: "comments",
      status: "unavailable",
      reason: "Comments and annotations have no server read API.",
    };
    stages.push(unavailable);
    announce(unavailable);
    await load("keywords", async () => {
      await read("keywords.project.list", {});
      if (hasTime()) await read("discover.concepts", {});
      const choices = new Map<string, readonly string[]>();
      const remember = (labels: readonly string[]) => {
        if (labels.length && labels.length <= 200) choices.set(JSON.stringify(labels), labels);
      };
      for (const record of records) {
        if (record.method === "library.source")
          remember((record.result as Methods["library.source"]["result"]).metadata.keywords);
        if (record.method === "discover.run")
          for (const work of (record.result as Methods["discover.run"]["result"]).results)
            remember(work.details?.keywords ?? []);
        if (record.method === "discover.expansion")
          for (const work of (record.result as Methods["discover.expansion"]["result"]).candidates)
            remember(work.details?.keywords ?? []);
      }
      for (const labels of [...choices.values()].slice(0, MAX_KEYWORD_CHOICES))
        if (hasTime()) await read("keywords.recognise", { labels });
    });
    if (revision !== options.revision())
      throw new MethodError("project_changed", "Project changed during preparation; prepare again");
    return { projectPath: options.projectDir, stages, records };
  };
}
