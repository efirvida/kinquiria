import type { Events, Methods, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";

type Ask = (params: never) => Promise<unknown>;
type ViewMethod = Methods["folders.view"]["params"]["method"];
type FarMethod = Methods["folders.python"]["params"]["method"];

/**
 * A notebook of a folder of there has the folder in its path, and so has a run: the notebooks of every folder are kept
 * together, as those of the project are.
 */
export const farPath = (folder: string, path: string): string => `${folder}/${path}`;
/** Its path as the person knows it, without the folder. */
export const ownPath = (path: string): string => path.slice(path.indexOf("/") + 1);
/** How the agent is told where a file is: its tools ask for the folder. */
export const inWords = ({ id, computer }: { readonly id: string; readonly computer: string }) =>
  ` of the folder ${id} of the computer ${computer}`;
const folderOf = (path: string): string => path.slice(0, path.indexOf("/"));

/** The bridge as the notebooks of those folders see it: what is asked of one goes to its folder, and what it tells comes with it. */
export function farNotebookBridge(bridge: WorkbenchBridge): WorkbenchBridge {
  const theirs = async (method: FarMethod, params: Record<string, unknown>): Promise<unknown> => {
    const key = params.path === undefined ? "runId" : "path";
    const whole = String(params[key]);
    const id = folderOf(whole);
    const answer = (await bridge.request("folders.python", {
      id,
      method,
      params: { ...params, [key]: ownPath(whole) },
    })) as Record<string, unknown>;
    return typeof answer.runId === "string"
      ? { ...answer, runId: farPath(id, answer.runId) }
      : answer;
  };
  return {
    request: ((method: string, params: Record<string, unknown>) => {
      if (method === "references.create" && params.from === "notebook") {
        const anchor = params.anchor as { readonly notebook: string };
        return bridge.request("folders.python", {
          id: folderOf(anchor.notebook),
          method,
          params: { ...params, anchor: { ...anchor, notebook: ownPath(anchor.notebook) } },
        });
      }
      if (/^notebook\.(?!permissions\.)/.test(method)) return theirs(method as FarMethod, params);
      return bridge.request(method as never, params as never);
    }) as WorkbenchBridge["request"],
    subscribe: (listener) =>
      bridge.subscribe((event) => {
        if (event.event !== "folders.python") {
          if (!/^(notebook|files)\./.test(event.event)) listener(event);
          return;
        }
        const { id, event: name, data } = event.data as Events["folders.python"];
        if (!name.startsWith("notebook.")) return;
        const told = { ...(data as Record<string, unknown>) };
        for (const key of ["path", "runId"])
          if (typeof told[key] === "string") told[key] = farPath(id, told[key]);
        listener({ event: name, data: told } as never);
      }),
  };
}

/**
 * The bridge as the files of a folder of another computer see it (ADR-0108, decision 14): what is asked of a file is asked of
 * that folder, so the tree, the editor and the comparison of Files are used as they are. What only the project has, as its
 * snapshots, is not asked with a path of there: it could be the name of another file here. Its scripts run in the console of the
 * folder, and what that console tells comes as if it were the one of the project.
 */
export function farBridge(bridge: WorkbenchBridge, id: string): WorkbenchBridge {
  const there: Readonly<Record<string, Ask>> = {
    "files.tree": async ({ dir }: Methods["files.tree"]["params"]) => ({
      ...(await bridge.request("folders.tree", { id, ...(dir === undefined ? {} : { dir }) })),
      vcs: "none",
      changed: 0,
    }),
    "files.read2": ({ path }: Methods["files.read2"]["params"]) =>
      bridge.request("folders.read", { id, path }),
    "files.write": ({ json: _, text = "", ...rest }: Methods["files.write"]["params"]) =>
      bridge.request("folders.write", { id, text, ...rest }),
    "files.create": ({ path }: Methods["files.create"]["params"]) =>
      bridge.request("folders.create", { id, path }),
    "files.mkdir": ({ path }: Methods["files.mkdir"]["params"]) =>
      bridge.request("folders.mkdir", { id, path }),
    "files.rename": ({ from, to }: Methods["files.rename"]["params"]) =>
      bridge.request("folders.rename", { id, from, to }),
    "files.delete": ({ path }: Methods["files.delete"]["params"]) =>
      bridge.request("folders.delete", { id, path }),
  };
  return {
    request: ((method: string, params: never) => {
      const ask = there[method];
      if (ask !== undefined) return ask(params);
      // What a viewer asks of the file it shows.
      if (/^(files\.(read|rows)$|hdf5\.|fits\.|mesh\.(open|values|cut)$)/.test(method))
        return bridge.request("folders.view", { id, method: method as ViewMethod, params });
      // The notes that are made here are of what its console drew.
      if (/^(scripts\.run$|console\.|references\.create$)/.test(method))
        return bridge.request("folders.python", { id, method: method as FarMethod, params });
      if (
        method !== "notes.tagSuggestions" &&
        /^(files|history|notes|columns|charts|figures)\./.test(method)
      )
        return Promise.reject(new Error(`${method} is not for a folder of another computer`));
      return bridge.request(method as never, params);
    }) as WorkbenchBridge["request"],
    // A change of a file of the project says nothing of one of there that is called the same.
    subscribe: (listener) =>
      bridge.subscribe((event) => {
        if (event.event === "folders.python") {
          const told = event.data as Events["folders.python"];
          if (told.id === id && /^(console|files)\./.test(told.event))
            listener({ event: told.event, data: told.data } as never);
        } else if (!/^(files\.changed$|console\.)/.test(event.event)) listener(event);
      }),
  };
}
