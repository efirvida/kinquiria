import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";

/** What only the desktop application can do. It travels through the bridge as requests of its own (main.ts), outside the server's methods. */
interface Desktop {
  request(
    method: "dialog.chooseFolder" | "dialog.chooseFile" | "dialog.chooseDocument",
    params: object,
  ): Promise<string | null>;
  request(method: "shell.openExternal", params: { url: string }): Promise<boolean>;
  /** Opens the description of a project that could not be opened, in the editor the system uses for it. */
  request(method: "shell.openDescription", params: { project: string }): Promise<boolean>;
  request(method: "shell.showFolder", params: { path: string }): Promise<boolean>;
}

/** Whether the interface runs in the desktop application; a browser has no file dialogs. */
export const isDesktop = (): boolean => window.workbench !== undefined;

export const desktop = (bridge: WorkbenchBridge): Desktop => bridge as unknown as Desktop;
