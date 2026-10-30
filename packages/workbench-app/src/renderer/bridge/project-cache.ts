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
  "library.sameWork",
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
  let ready = false;
  let preparing: Promise<void> | undefined;
  const values = new Map<string, Promise<unknown>>();
  const clear = () => {
    epoch++;
    ready = false;
    preparing = undefined;
    values.clear();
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
      clear();
      const session = event.data as Methods["project.session"]["result"];
      if (session.prepared && session.active?.path === session.prepared.projectPath)
        adopt(session.prepared);
    } else if (
      event.event.endsWith(".changed") ||
      event.event === "agent.state" ||
      event.event === "agent.item"
    )
      clear();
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
      const version = epoch;
      await prepare();
      if (version !== epoch) throw stale();
      const key = keyOf(method, params);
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
    },
  };
  return {
    bridge,
    invalidate(method: string, params: unknown) {
      values.delete(keyOf(method, params));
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
