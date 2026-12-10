import type { MenuItem } from "../../ui/ContextMenu";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { checkName } from "./newEntry.ts";

/** What the right click, the Menu key or Shift+F10 landed on in the tree. */
export interface TreeTarget {
  readonly kind: "file" | "dir";
  readonly path: string;
  readonly name: string;
}

/** What the tree's menu can do. A row whose action is not built has no action here and is drawn with its reason. */
export interface TreeActions {
  open(): void;
  copyPath(): void;
  newFile(): void;
  newFolder(): void;
  rename(): void;
  remove(): void;
  importPdfs(): void;
}

/** Files the notebook and the data viewer are offered for (context-menus.html: "Data files also offer…"). */
export const DATA_FILE = /\.(csv|tsv)$/i;

const NO_SIDE = "Files shows one file at a time";
const NO_REVEAL = "the desktop shell has no call to show a file in the file manager";
const NO_COPY = "the server has no method that copies a file";
const NO_NOTEBOOK = "opening a file in a notebook is not built";
const NO_AGENT = "the dock's agent takes no request from the tree yet";

/**
 * The rows of the "File tree" card of context-menus.html, in its order: primary action, clipboard, new, rename, the
 * data file's own, the agent's under one submenu, and the destructive one last after a separator. What does not apply
 * is left out (the page's rule); what applies and is not built is drawn without an action, with the reason.
 * A folder has no card: it is the same menu without what only a file has, and with the import it already had.
 */
export function treeMenu(
  target: TreeTarget,
  act: TreeActions,
): { label: string; items: readonly MenuItem[] } {
  const isDir = target.kind === "dir";
  const data = !isDir && DATA_FILE.test(target.name);
  const items: MenuItem[] = [
    { label: "Open", hint: "Enter", run: act.open },
    ...(isDir
      ? []
      : [{ label: "Open to the side", hint: "Ctrl+Enter", reason: NO_SIDE } satisfies MenuItem]),
    { label: "Reveal in file manager", reason: NO_REVEAL },
    { label: "Copy path", hint: "Ctrl+Alt+C", run: act.copyPath },
    { label: "New file…", before: true, run: act.newFile },
    { label: "New folder…", run: act.newFolder },
    { label: "Rename…", hint: "F2", before: true, run: act.rename },
    ...(isDir ? [] : [{ label: "Duplicate", reason: NO_COPY } satisfies MenuItem]),
    ...(data
      ? [
          { label: "Add to notebook", before: true, reason: NO_NOTEBOOK } satisfies MenuItem,
          { label: "Open in data viewer", run: act.open } satisfies MenuItem,
        ]
      : []),
    ...(isDir
      ? [
          {
            label: "Import PDFs into library…",
            before: true,
            run: act.importPdfs,
          } satisfies MenuItem,
        ]
      : [
          {
            label: "Ask the agent",
            icon: "sparkle",
            before: true,
            children: [
              { label: "Summarise", reason: NO_AGENT },
              ...(data ? [{ label: "Profile data", reason: NO_AGENT }] : []),
            ],
          } satisfies MenuItem,
        ]),
    { label: "Delete…", hint: "Del", before: true, run: act.remove },
  ];
  return { label: `File tree, ${isDir ? "folder" : data ? "data file" : "file"}`, items };
}

export type RenameCheck = { path: string } | { unchanged: true } | { error: string };

/** A name typed over an entry's own: one name, in the same folder. The server refuses the rest (taken, the application's folder). */
export function checkRename(typed: string, entry: TreeTarget): RenameCheck {
  if (typed.includes("/")) return { error: "A name cannot contain /." };
  const dir = entry.path.includes("/") ? entry.path.slice(0, entry.path.lastIndexOf("/")) : "";
  const checked = checkName(typed, "file", dir);
  if ("error" in checked) return checked;
  return checked.path === entry.path ? { unchanged: true } : checked;
}

/** The tab a path names, after `from` (a file, or a folder and all inside it) became `to`. */
const follow = (path: string, from: string, to: string): string =>
  path === from ? to : path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path;

/** The open tabs and the active one after a rename: each keeps its place and takes the new path. */
export function followRename(
  tabs: readonly string[],
  active: string | undefined,
  from: string,
  to: string,
): { tabs: string[]; active: string | undefined } {
  return {
    tabs: tabs.map((path) => follow(path, from, to)),
    active: active === undefined ? undefined : follow(active, from, to),
  };
}
