import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";

/** What only the desktop application can do. It travels through the bridge as requests of its own (main.ts), outside the server's methods. */
interface Desktop {
  request(
    method:
      | "dialog.chooseFolder"
      | "dialog.chooseFile"
      | "dialog.chooseEndnote"
      | "dialog.chooseDocument"
      | "dialog.chooseVocabulary"
      | "dialog.chooseReview"
      | "dialog.chooseLibrary"
      | "dialog.chooseKey",
    params: object,
  ): Promise<string | null>;
  /** Writes bytes (base64) where the person chooses; the name the file got, or null when they chose none. */
  request(
    method: "dialog.saveFile",
    params: { name: string; data: string },
  ): Promise<string | null>;
  /** The language of the person, and the words of what the system draws: the menu of a text, and the dialogs. */
  request(
    method: "window.writing",
    params: { language: string; words: Record<string, string> },
  ): Promise<boolean>;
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
  /**
   * Copies files and folders into the project: those dropped, in the folder `to` of the project (its own without it), or
   * those chosen in the system's dialog (null: cancelled).
   */
  request(
    method: "files.add",
    params: { files?: readonly File[]; to?: string },
  ): Promise<{ readonly added: string[]; readonly refused: string[] } | null>;
  /** Shows a file or a folder of the project in the file manager of the system. */
  request(method: "shell.showPath", params: { path: string }): Promise<boolean>;
  /** Shows a folder or a file outside the project there. */
  request(method: "shell.showFolder", params: { path: string }): Promise<boolean>;
}

/** Whether the interface runs in the desktop application; a browser has no file dialogs. */
export const isDesktop = (): boolean => window.workbench !== undefined;

/** Opens a page of the web in the person's browser. */
export function openPage(bridge: WorkbenchBridge, url: string): void {
  if (isDesktop()) void desktop(bridge).request("shell.openExternal", { url });
  else window.open(url, "_blank", "noopener");
}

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

/** Saves a file the server made (base64) outside the project; the name it got, or null when the person chose no place. */
export async function saveFile(
  bridge: WorkbenchBridge,
  name: string,
  data: string,
): Promise<string | null> {
  if (isDesktop()) return desktop(bridge).request("dialog.saveFile", { name, data });
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes]));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

export const desktop = (bridge: WorkbenchBridge): Desktop => bridge as unknown as Desktop;
