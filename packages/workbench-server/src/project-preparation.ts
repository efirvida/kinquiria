import { readProject } from "@gentle-science/harness";
import { MethodError } from "./errors.js";
import type { Methods, WorkbenchEvent } from "./protocol.js";
import type { PreparedRecord } from "./methods/project-preparation.js";

type Snapshot = Methods["project.prepare"]["result"];
type Stage = Snapshot["stages"][number];
/** Only public, local, nonbinary projections. Every invocation reads current data anew. */
export function createProjectPreparation(options: {
  projectDir: string;
  read<M extends keyof Methods>(method: M, params: Methods[M]["params"]): Promise<Methods[M]["result"]>;
  emit(event: WorkbenchEvent): void;
  revision(): number;
}) {
  return async (): Promise<Snapshot> => {
    readProject(options.projectDir); // A damaged descriptor is never replaced or reported ready.
    const revision = options.revision();
    const records: PreparedRecord[] = [];
    const stages: Stage[] = [];
    const announce = (stage: Stage) => options.emit({ event: "project.preparing", data: { projectPath: options.projectDir, stage } });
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
      const libraries = await read("library.libraries", {});
      // Match the table's first-page request, for the aggregate and each switcher choice.
      for (const libraryId of [undefined, ...libraries.path.filter((l) => l.status === "ok" || l.status === "unnamed").map((l) => l.id)]) {
        const scope = libraryId === undefined ? {} : { libraryId };
        let offset = 0;
        while (true) {
          const page = await read("library.sources", { ...scope, ...(offset ? { offset } : {}), limit: 100 });
          for (const row of page.rows) {
            if (!records.some((r) => r.method === "library.source" && (r.params as { qualifiedRef: string }).qualifiedRef === row.qualifiedRef))
              await read("library.source", { qualifiedRef: row.qualifiedRef });
          }
          offset += page.rows.length;
          if (offset >= page.total || page.rows.length === 0) break;
        }
      }
      await read("library.sameWork", {});
    });
    await load("saved-search-results", async () => {
      await read("discover.providers", {});
      const saved = await read("discover.saved.list", {});
      const runs = await read("discover.runs", {});
      const runIds = new Set([...runs.runs.map((run) => run.id),
        ...saved.saved.flatMap((search) => search.lastRunId ? [search.lastRunId] : [])]);
      for (const runId of runIds) await read("discover.run", { runId });
      const expansions = await read("discover.expansions", {});
      for (const expansion of expansions.expansions) await read("discover.expansion", { expansionId: expansion.id });
    });
    // Neither manuscript proposals nor source metadata are comment/annotation threads.
    const unavailable: Stage = { stage: "comments", status: "unavailable", reason: "Comments and annotations have no server read API." };
    stages.push(unavailable);
    announce(unavailable);
    await load("keywords", async () => {
      await read("keywords.project.list", {});
      await read("discover.concepts", {});
      const choices = new Map<string, readonly string[]>();
      const remember = (labels: readonly string[]) => {
        if (labels.length && labels.length <= 200) choices.set(JSON.stringify(labels), labels);
      };
      for (const record of records) {
        if (record.method === "library.source") remember((record.result as Methods["library.source"]["result"]).metadata.keywords);
        if (record.method === "discover.run")
          for (const work of (record.result as Methods["discover.run"]["result"]).results) remember(work.details?.keywords ?? []);
        if (record.method === "discover.expansion")
          for (const work of (record.result as Methods["discover.expansion"]["result"]).candidates) remember(work.details?.keywords ?? []);
      }
      for (const labels of choices.values()) await read("keywords.recognise", { labels });
    });
    if (revision !== options.revision()) throw new MethodError("project_changed", "Project changed during preparation; prepare again");
    return { projectPath: options.projectDir, stages, records };
  };
}
