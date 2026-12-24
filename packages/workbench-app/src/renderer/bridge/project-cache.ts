import {
  type MethodName,
  type Methods,
  validateResult,
  type WorkbenchBridge,
} from "@kinquiria/workbench-server/protocol";

type Snapshot = Methods["project.prepare"]["result"];
// Keep this allowlist local: the renderer must not import the server's runtime services.
const reads = new Set<string>([
  "library.libraries",
  "library.sources",
  "library.source",
  "discover.providers",
  "discover.saved.list",
  "discover.runs",
  "discover.run",
  "discover.expansions",
  "discover.expansion",
  "discover.concepts",
  "keywords.project.list",
  "keywords.recognise",
]);
/**
 * Heavy reads: answers that take seconds and that a person comes back to (the bibliometrics of a selection). They stay loaded
 * between visits to a tab, so coming back shows them at once, and are dropped only when the data changes, not by agent traffic.
 */
const heavy = new Set<string>(["project.bibliometrics"]);
/** A read that keeps racing change events is answered after this many starts over, with the newest answer. */
const MAX_STARTS = 3;
const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, v]) => [key, canonical(v)]),
    );
  return value;
};
const keyOf = (method: string, params: unknown) => {
  // The sources API defines absent offset and offset: 0 identically; both screens use them.
  const normalized =
    method === "library.sources" &&
    params &&
    typeof params === "object" &&
    "offset" in params &&
    params.offset === 0
      ? { ...params, offset: undefined }
      : params;
  return JSON.stringify([method, canonical(normalized)]);
};
const stale = () =>
  Object.assign(new Error("The project data changed"), { code: "project_changed" });

/** A bridge-lifetime cache, not a project-name cache: A/B/A always adopts a new snapshot. */
export function createProjectCache(raw: WorkbenchBridge) {
  let epoch = 0;
  /** Counts the changes of the project itself; a change of its data keeps it. */
  let project = 0;
  let ready = false;
  let preparing: Promise<void> | undefined;
  const values = new Map<string, Promise<unknown>>();
  const kept = new Map<string, { result: unknown }>();
  let keptEpoch = 0;
  const dropKept = () => {
    keptEpoch++;
    kept.clear();
  };
  /**
   * Forgets what was read. A project that was just opened is prepared whole before its first read; after a change of its data
   * each view reads again only what it shows, because preparing takes seconds and everything else would wait for it.
   */
  const clear = ({ keepHeavy = false, opened = false } = {}) => {
    epoch++;
    ready = !opened;
    preparing = undefined;
    values.clear();
    if (!keepHeavy) dropKept();
  };
  const adopt = (snapshot: Snapshot) => {
    if (validateResult("project.prepare", snapshot).length)
      throw new Error("Invalid project preparation snapshot");
    for (const record of snapshot.records)
      values.set(keyOf(record.method, record.params), Promise.resolve(record.result));
    ready = true;
  };
  const stop = raw.subscribe((event) => {
    if (event.event === "project.changed") {
      project++;
      clear({ opened: true });
      const session = event.data as Methods["project.session"]["result"];
      if (session.prepared && session.active?.path === session.prepared.projectPath)
        adopt(session.prepared);
    } else if (event.event === "agent.state" || event.event === "agent.item")
      clear({ keepHeavy: true });
    else if (event.event.endsWith(".changed")) clear();
  });
  const prepare = (): Promise<void> => {
    if (ready) return Promise.resolve();
    if (!preparing) {
      const version = epoch;
      const pending = raw.request("project.prepare", {}).then((snapshot) => {
        if (version !== epoch) throw stale();
        adopt(snapshot);
      });
      preparing = pending;
      void pending.catch(() => {
        if (preparing === pending) preparing = undefined;
      });
    }
    return preparing;
  };
  const bridge: WorkbenchBridge = {
    subscribe: (listener) => raw.subscribe(listener),
    async request<M extends MethodName>(
      method: M,
      params: Methods[M]["params"],
    ): Promise<Methods[M]["result"]> {
      if (heavy.has(method)) {
        const key = keyOf(method, params);
        const hit = kept.get(key);
        if (hit) return hit.result as Methods[M]["result"];
        const version = keptEpoch;
        const result = await raw.request(method, params);
        // An answer that arrives after the data changed is shown, but not kept as if it were current.
        if (version === keptEpoch) kept.set(key, { result });
        return result;
      }
      if (!reads.has(method)) {
        const version = epoch;
        const result = await raw.request(method, params);
        // On initial desktop mount, session can already carry the restored preparation.
        if (method === "project.session" && version === epoch) {
          const session = result as Methods["project.session"]["result"];
          if (session.prepared && session.active?.path === session.prepared.projectPath)
            adopt(session.prepared);
        }
        return result;
      }
      const key = keyOf(method, params);
      const startedIn = project;
      for (let start = 1; start < MAX_STARTS; start++) {
        const version = epoch;
        try {
          await prepare();
          if (version !== epoch) throw stale();
          let pending = values.get(key);
          if (!pending) {
            pending = raw.request(method, params).then((result) => {
              if (version !== epoch) throw stale();
              return result;
            });
            values.set(key, pending);
            const saved = pending;
            void pending.catch(() => {
              if (values.get(key) === saved) values.delete(key);
            });
          }
          const result = await pending;
          if (version !== epoch) throw stale();
          return result as Methods[M]["result"];
        } catch (failure) {
          // A read of another project is never answered; one that only raced changes of its data starts over.
          if ((failure as { code?: string }).code !== "project_changed" || project !== startedIn)
            throw failure;
        }
      }
      // The data kept changing under the read: the newest answer is returned as it is, and never kept as current.
      return (await raw.request(method, params)) as Methods[M]["result"];
    },
  };
  return {
    bridge,
    invalidate(method: string, params: unknown) {
      values.delete(keyOf(method, params));
      kept.delete(keyOf(method, params));
    },
    /** What a heavy read last answered, known without asking; absent for a read that is not kept, or after a change. */
    peek(method: string, params: unknown): { result: unknown } | undefined {
      return kept.get(keyOf(method, params));
    },
    dispose() {
      clear();
      stop();
    },
  };
}

const caches = new WeakMap<WorkbenchBridge, ReturnType<typeof createProjectCache>>();
export function projectCache(bridge: WorkbenchBridge) {
  let cache = caches.get(bridge);
  if (!cache) {
    cache = createProjectCache(bridge);
    caches.set(bridge, cache);
    caches.set(cache.bridge, cache);
  }
  return cache;
}
