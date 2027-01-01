import { formatOf } from "@kinquiria/formats";
import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
import type { MenuRow } from "../../ui/Menu";
import { choicesFor, viewerFor } from "../../viewers/index.ts";
import { askRow } from "../../viewers/shared/askRow.ts";
import type { CellPlace, DocumentRead, HostRows, Workspace } from "../../viewers/types";

/** What a menu of Files can do with a file, wherever the menu is opened from: the tree, a tab or the "…". */
export interface FileActions {
  /** Go to the place of work of this kind of file, or make something there that reads it. */
  leaveTo(place: Workspace, path: string, make?: Making, cell?: CellPlace): void;
  /** Hand it to the application of the system, or show it in the file manager; absent in the browser. */
  readonly openInSystem: ((path: string) => void) | undefined;
  readonly showInSystem: ((path: string) => void) | undefined;
  openAs(path: string, viewer: string): void;
  always(path: string): void;
  ask(path: string, task: string | undefined): void;
  copyPath(path: string): void;
  /** The viewer of a file that is open; `undefined` for one that is not. */
  viewerOf(path: string): string | undefined;
  readOf(path: string): DocumentRead | undefined;
}

/** What Analysis makes for a table: a notebook or a script that reads it. */
export type Making = "notebook" | "script";

const say = (message: MessageDescriptor): string => i18n._(message);
const DESKTOP = msg`Only the desktop application can do this.`;

/** The extension of a name, without its dot; "" when it has none. */
export const extensionOf = (path: string): string => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1);
};

const PLACES: Record<string, Workspace> = {
  ipynb: "analysis",
  py: "analysis",
  canvas: "notes",
};
export const placeOf = (path: string): Workspace | undefined =>
  PLACES[extensionOf(path).toLowerCase()];

const NAMES = {
  analysis: msg`Analysis`,
  notes: msg`Notes`,
  claims: msg`Claims`,
  library: msg`Library`,
} as const;
/** A place of the application that Files can be left for. */
export type Place = keyof typeof NAMES;
/** The name of the application's place in "Open in …". */
export const placeName = (place: Place): string => say(NAMES[place]);
/** The place that has this name; a viewer names the place it asks for. */
export const placeNamed = (name: string): Place | undefined =>
  (Object.keys(NAMES) as Place[]).find((place) => placeName(place) === name);

export function openInRow(path: string, act: FileActions): MenuRow {
  const place = placeOf(path);
  const system = act.openInSystem;
  return {
    label: say(msg`Open in`),
    sub: [
      ...(place === undefined
        ? []
        : [{ label: placeName(place), run: () => act.leaveTo(place, path) }]),
      ...(formatOf(path) === "csv"
        ? [
            {
              label: say(msg`A notebook`),
              run: () => act.leaveTo("analysis", path, "notebook"),
            },
            {
              label: say(msg`A new script`),
              run: () => act.leaveTo("analysis", path, "script"),
            },
          ]
        : []),
      {
        label: say(msg`The application of your system`),
        ...(system === undefined ? { reason: say(DESKTOP) } : { run: () => system(path) }),
      },
    ],
  };
}

/** The viewers a file can open with, by its name: the file of a tab may already be read as text. */
export const viewersOf = (path: string, read?: DocumentRead) =>
  choicesFor({ path, format: formatOf(path), ...(read !== undefined && { read }) }).map(
    (viewer) => ({
      id: viewer.id,
      label: viewer.label({ path, read: read ?? ({ path } as DocumentRead) }),
    }),
  );

/** The viewer a file opens with now, or would open with. */
export const viewerNow = (path: string, act: Pick<FileActions, "viewerOf">): string =>
  viewerFor(formatOf(path), act.viewerOf(path)).id;

/** Nothing when only one viewer opens the file. */
export function openAsRow(path: string, act: FileActions): MenuRow[] {
  const choices = viewersOf(path, act.readOf(path));
  if (choices.length < 2) return [];
  const now = viewerNow(path, act);
  const ext = extensionOf(path);
  return [
    {
      label: say(msg`Open as`),
      sub: [
        ...choices.map(({ id, label }) => ({
          label,
          radio: true,
          checked: id === now,
          run: () => act.openAs(path, id),
        })),
        ...(ext === ""
          ? []
          : [
              "-" as const,
              { label: say(msg`Always open .${{ ext }} files as…`), run: () => act.always(path) },
            ]),
      ],
    },
  ];
}

/** What the agent is asked of a file from outside it: by what the file is. */
export function tasksOf(path: string): readonly string[] {
  const format = formatOf(path);
  return format === "csv"
    ? [say(msg`Summarise`), say(msg`Check the data`)]
    : format === "latex"
      ? [say(msg`Summarise`), say(msg`Check against its sources`)]
      : [say(msg`Summarise`), say(msg`Explain`)];
}

const copyPathRow = (path: string, act: FileActions): MenuRow => ({
  label: say(msg`Copy path`),
  keys: "Ctrl+Alt+C",
  run: () => act.copyPath(path),
});
const showRow = (path: string, act: FileActions): MenuRow => {
  const show = act.showInSystem;
  return {
    label: say(msg`Show in the file manager`),
    ...(show === undefined ? { reason: say(DESKTOP) } : { run: () => show(path) }),
  };
};

/** What the host puts at the disposal of a viewer's own "…". */
export const hostRows = (path: string, act: FileActions): Omit<HostRows, "compare"> => ({
  openIn: openInRow(path, act),
  openAs: openAsRow(path, act),
  copyPath: copyPathRow(path, act),
  show: showRow(path, act),
});

/** What the tree can do besides: its own names and folders. */
export interface TreeActions extends FileActions {
  /** Opens it beside the file that is open. */
  openAside(path: string): void;
  newFile(dir: string): void;
  /** Takes it, or all the ones selected with it, to be pasted. */
  copy(path: string, cut: boolean): void;
  /** Puts in this folder what was copied or cut; absent when nothing was. */
  paste?: ((dir: string) => void) | undefined;
  newFolder(dir: string): void;
  rename(path: string): void;
  duplicate(path: string): void;
  remove(path: string): void;
  importPdfs(dir: string): void;
}

/** Copying and moving, as in every file manager. */
const takeRows = (path: string, act: TreeActions): MenuRow[] => [
  {
    label: say(msg({ message: "Cut", context: "file" })),
    keys: "Ctrl+X",
    run: () => act.copy(path, true),
  },
  {
    label: say(msg({ message: "Copy", context: "file" })),
    keys: "Ctrl+C",
    run: () => act.copy(path, false),
  },
];

/** The menu of several rows of the tree. */
export const severalRows = (path: string, act: TreeActions): readonly MenuRow[] => [
  ...takeRows(path, act),
  "-",
  { label: say(msg`Delete…`), keys: "Del", danger: true, run: () => act.remove(path) },
];

/** The menu of a row of the tree: eight rows at most, the ones of its kind first. */
export function treeRows(
  target: { readonly kind: "file" | "dir"; readonly path: string },
  act: TreeActions,
): readonly MenuRow[] {
  const { path } = target;
  const rename: MenuRow = { label: say(msg`Rename…`), keys: "F2", run: () => act.rename(path) };
  const remove: MenuRow = {
    label: say(msg`Delete…`),
    keys: "Del",
    danger: true,
    run: () => act.remove(path),
  };
  if (target.kind === "dir")
    return [
      { label: say(msg`New file…`), run: () => act.newFile(path) },
      { label: say(msg`New folder…`), run: () => act.newFolder(path) },
      "-",
      // The mockup has no place for it; the folder is what it acts on, so it stays in the folder's menu.
      { label: say(msg`Import PDFs into library…`), run: () => act.importPdfs(path) },
      "-",
      rename,
      {
        label: say(msg`Copy or move`),
        sub: [
          ...takeRows(path, act),
          {
            label: say(msg({ message: "Paste here", context: "file" })),
            keys: "Ctrl+V",
            ...(act.paste === undefined
              ? { reason: say(msg`Copy or cut a file first.`) }
              : { run: () => act.paste?.(path) }),
          },
          "-",
          copyPathRow(path, act),
        ],
      },
      showRow(path, act),
      "-",
      remove,
    ];
  return [
    { label: say(msg`Open to the side`), keys: "Ctrl+Enter", run: () => act.openAside(path) },
    openInRow(path, act),
    ...openAsRow(path, act),
    "-",
    rename,
    { label: say(msg`Duplicate`), run: () => act.duplicate(path) },
    {
      label: say(msg`Copy or move`),
      sub: [...takeRows(path, act), "-", copyPathRow(path, act), showRow(path, act)],
    },
    askRow(tasksOf(path), (task) => act.ask(path, task)),
    "-",
    remove,
  ];
}

export interface TabActions extends FileActions {
  /** Shows it on both sides; `down`: one above the other. */
  openAside(path: string, down?: boolean): void;
  close(path: string): void;
  closeOthers(path: string): void;
  closeRight(path: string): void;
  reveal(path: string): void;
  /** Saves a copy of a kept result in the folder of the project, and opens it. */
  saveCopy(path: string): void;
  /** Asks to delete a kept result, or says what uses it. */
  removeKept(path: string): void;
}

/** What the tab of a file and that of a check share: closing it, and showing it on both sides. */
export const placeRows = (
  path: string,
  place: { readonly alone: boolean; readonly last: boolean },
  act: Pick<TabActions, "close" | "closeOthers" | "closeRight" | "openAside">,
): readonly MenuRow[] => [
  { label: say(msg`Close`), keys: "Ctrl+W", run: () => act.close(path) },
  {
    label: say(msg`Close the others`),
    ...(place.alone
      ? { reason: say(msg`No other file is open.`) }
      : { run: () => act.closeOthers(path) }),
  },
  {
    label: say(msg`Close to the right`),
    ...(place.last
      ? { reason: say(msg`No file is open to its right.`) }
      : { run: () => act.closeRight(path) }),
  },
  "-",
  {
    label: say(msg`Split`),
    sub: [
      {
        label: say(msg`To the right`),
        keys: "Ctrl+\\",
        run: () => act.openAside(path, false),
      },
      { label: say(msg`Down`), run: () => act.openAside(path, true) },
    ],
  },
];

/** The menu of the tab of a file. */
export const tabRows = (
  path: string,
  place: { readonly alone: boolean; readonly last: boolean },
  act: TabActions,
): readonly MenuRow[] => [
  ...placeRows(path, place, act),
  openInRow(path, act),
  ...openAsRow(path, act),
  "-",
  { label: say(msg`Show in the tree`), run: () => act.reveal(path) },
  copyPathRow(path, act),
];

/** The "…" of a file whose viewer adds nothing of its own. */
export const plainRows = (
  host: Omit<HostRows, "compare">,
  own: readonly MenuRow[],
  ask: MenuRow,
): readonly MenuRow[] => [
  host.openIn,
  ...host.openAs,
  "-",
  host.copyPath,
  host.show,
  ...(own.length === 0 ? [] : (["-", ...own] as const)),
  "-",
  ask,
];
