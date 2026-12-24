import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";

/** What only the desktop application can do. It travels through the bridge as requests of its own (main.ts), outside the server's methods. */
interface Desktop {
  request(
    method:
      | "dialog.chooseFolder"
      | "dialog.chooseFile"
      | "dialog.chooseDocument"
      | "dialog.chooseVocabulary",
    params: object,
  ): Promise<string | null>;
  request(method: "shell.openExternal", params: { url: string }): Promise<boolean>;
  /** Opens the description of a project that could not be opened, in the editor the system uses for it. */
  request(method: "shell.openDescription", params: { project: string }): Promise<boolean>;
  /** One of the person's own publisher rules, or their folder. */
  request(method: "shell.openRules", params: { path?: string }): Promise<boolean>;
  /** A message of the operating system (`title`), a sound, or both; pressing the message brings the window to the front. */
  request(
    method: "shell.notify",
    params: { title?: string; body?: string; sound: boolean },
  ): Promise<boolean>;
  /** Copies files into the project folder: those dropped, or those chosen in the system's dialog (null: cancelled). */
  request(
    method: "files.add",
    params: { files?: readonly File[] },
  ): Promise<{ readonly added: string[]; readonly refused: string[] } | null>;
  request(method: "shell.showFolder", params: { path: string }): Promise<boolean>;
}

/** Whether the interface runs in the desktop application; a browser has no file dialogs. */
export const isDesktop = (): boolean => window.workbench !== undefined;

/**
 * A place for a page of the person's browser whose address is not known yet. A browser opens a new tab only at the press
 * itself, so there it is opened empty and filled later; the desktop application opens the address when it comes.
 */
export function browserPage(bridge: WorkbenchBridge): { go(url: string): void; drop(): void } {
  if (isDesktop())
    return {
      go: (url) => void desktop(bridge).request("shell.openExternal", { url }),
      drop: () => undefined,
    };
  const tab = window.open("about:blank", "_blank");
  if (tab !== null) tab.opener = null;
  return {
    go: (url) => {
      if (tab !== null) tab.location.replace(url);
    },
    drop: () => tab?.close(),
  };
}

export const desktop = (bridge: WorkbenchBridge): Desktop => bridge as unknown as Desktop;
