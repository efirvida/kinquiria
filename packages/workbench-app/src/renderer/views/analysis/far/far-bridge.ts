import type { Methods, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";

type Ask = (params: never) => Promise<unknown>;

/**
 * The bridge as the files of a folder of another computer see it (ADR-0108, decision 14): what is asked of a file is asked of
 * that folder, so the tree, the editor and the comparison of Files are used as they are. What only the project has, as its
 * snapshots, is not asked with a path of there: it could be the name of another file here.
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
      if (/^(files|history|notes)\./.test(method))
        return Promise.reject(new Error(`${method} is not for a folder of another computer`));
      return bridge.request(method as never, params);
    }) as WorkbenchBridge["request"],
    // A change of a file of the project says nothing of one of there that is called the same.
    subscribe: (listener) =>
      bridge.subscribe((event) => {
        if (event.event !== "files.changed") listener(event);
      }),
  };
}
